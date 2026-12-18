<script lang="ts">
	import { profilesEnabled } from '$lib/profiles/runtime';
	import { availableName } from '$lib/profiles/catalog';
	import { profileManager, profileError } from '$lib/profiles/manager.svelte';
	import { SwitchFailure } from '$lib/profiles/coordination';
	import { isQuotaError } from '$lib/services/storage/quota';
	import { appDateTime } from '$lib/utils/app-format';
	import { getLocale } from '$lib/paraglide/runtime';
	import { saveFileChoices } from '$lib/db/save-file';
	import LegacySelector from '$lib/profiles/LegacySelector.svelte';
	import LocalBackups from '$lib/profiles/LocalBackups.svelte';
	import { Icon } from '$lib/components/ui';
	import { m } from '$lib/paraglide/messages';
	import SettingsSection from './SettingsSection.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import { pop, slideOpen } from '$lib/utils/motion';
	import {
		exportSave,
		importSave,
		getSaveFilePreview,
		downloadSaveFile,
		clearAllData,
		type SaveFile,
		type LegacySaveFile
	} from '$lib/db/export';

	let isExporting = $state(false);
	let isImporting = $state(false);
	let isClearing = $state(false);
	let showClearConfirm = $state(false);

	let fileSelection = 0;
	let choices = $state.raw<(SaveFile | LegacySaveFile)[]>([]);
	let member = $state(0);
	const pendingSave = $derived(choices[member]);
	const importPreview = $derived(pendingSave ? getSaveFilePreview(pendingSave) : null);
	let importMode = $state<'new' | 'merge' | 'replace'>(profilesEnabled ? 'new' : 'replace');
	let confirmName = $state('');
	let clearName = $state('');
	let clearError = $state('');
	const active = $derived(profileManager.active.name);
	let importError = $state<string | null>(null);
	let importSuccess = $state<{ imported: number; skipped: number } | null>(null);
	let exportMessage = $state<{ kind: 'success' | 'error'; text: string } | null>(null);

	let fileInput: HTMLInputElement;
	let fileName = $state('');

	function dataError(error: unknown, fallback: string) {
		if (isQuotaError(error)) return m.app_storage_full();
		return error instanceof SwitchFailure ? profileError(error) : fallback;
	}

	async function handleExport() {
		isExporting = true;
		exportMessage = null;
		try {
			const saveFile = profilesEnabled ? await profileManager.exportCurrent() : await exportSave();
			const { filename, savedToDownloads } = await downloadSaveFile(saveFile);
			// The browser shows its own download UI; the desktop app writes silently,
			// so tell the user where the file went.
			if (savedToDownloads) {
				exportMessage = { kind: 'success', text: m.app_data_export_saved({ filename }) };
			}
		} catch (e) {
			exportMessage = { kind: 'error', text: dataError(e, m.app_data_export_failed()) };
		} finally {
			isExporting = false;
		}
	}

	async function handleFileSelect(event: Event) {
		const file = (event.target as HTMLInputElement).files?.[0];
		if (!file) return;
		fileName = file.name;
		// A corrected file can have the same name as a failed import.
		fileInput.value = '';
		const selection = ++fileSelection;
		choices = [];
		member = 0;
		confirmName = '';
		if (profilesEnabled) importMode = 'new';
		importError = null;
		importSuccess = null;

		try {
			const text = await file.text();
			if (selection !== fileSelection) return;
			choices = saveFileChoices(JSON.parse(text));
			if (!choices.length) importError = m.app_data_import_invalid();
		} catch (error) {
			if (selection !== fileSelection) return;
			importError = error instanceof SyntaxError ? m.app_data_import_parse_failed() : m.app_data_import_read_failed();
		}
	}

	async function handleImport() {
		const saveFile = pendingSave;
		if (!saveFile || !importPreview || isImporting) return;

		isImporting = true;
		importError = null;

		try {
			if (profilesEnabled) {
				const mode = importMode;
				if (mode === 'new') {
					const name = availableName(importPreview.characterName, profileManager.profiles);
					await profileManager.create({
						name, importInto: destination => importSave(saveFile, 'replace', destination)
					});
				} else if (confirmName === active) {
					await profileManager.changeData(async () => { await importSave(saveFile, mode); }, mode);
				}
				return;
			}
			if (importMode === 'new') return;
			const result = await importSave(saveFile, importMode);
			importSuccess = result;
			choices = [];
			member = 0;

			// Refresh the page after a short delay to reload stores
			setTimeout(() => {
				window.location.reload();
			}, 1500);
		} catch (e) {
			importError = dataError(e, m.app_data_import_failed());
		} finally {
			isImporting = false;
		}
	}

	function cancelImport() {
		fileSelection++;
		choices = [];
		member = 0;
		importError = null;
		importSuccess = null;
		fileName = '';
	}

	async function handleClear() {
		if (!showClearConfirm) {
			clearName = clearError = '';
			showClearConfirm = true;
			return;
		}

		isClearing = true;
		try {
			// Reloads the page when it finishes
			if (profilesEnabled) {
				if (clearName === active) await profileManager.reset();
			} else await clearAllData();
		} catch (e) {
			clearError = dataError(e, profilesEnabled ? m.app_profile_save_failed() : m.app_data_clear_failed());
		} finally {
			isClearing = false;
		}
	}
</script>

<div class="data-management">
	<header class="page-header"><h2>{m.app_data_title()}</h2>
	<p>
		{profilesEnabled ? m.app_profile_data_description() : m.app_data_description()}
	</p></header>

	<div class="actions">
		{#if profilesEnabled}<LocalBackups />{/if}

		<!-- Export -->
		<SettingsSection title={m.app_data_export_title()} description={profilesEnabled ? m.app_profile_export_detail() : m.app_data_export_description()}>
			<Button variant="secondary" onclick={handleExport} disabled={isExporting}>
				{#snippet children()}
					{#if isExporting}
						{m.app_data_exporting()}
					{:else}
						<Icon name="download" size={16} />
						{m.app_data_download()}
					{/if}
				{/snippet}
			</Button>
			{#if exportMessage}
				<div
					role={exportMessage.kind === 'error' ? 'alert' : 'status'}
					class={exportMessage.kind === 'error' ? 'error-message' : 'success-message'}
					transition:pop={{ duration: 200, y: 6 }}
				>
					<Icon name={exportMessage.kind === 'error' ? 'alert' : 'check-circle'} size={16} />
					<span>{exportMessage.text}</span>
				</div>
			{/if}
		</SettingsSection>

		<!-- Import -->
		<SettingsSection title={m.app_data_import_title()} description={m.app_data_import_description()}>

			<input
				type="file"
				accept=".json"
				onchange={handleFileSelect}
				disabled={isImporting}
				bind:this={fileInput}
				hidden aria-label={m.app_data_import_file_aria()}
			/>
			<div class="file-choice">
				<Button variant="secondary" disabled={isImporting} onclick={() => fileInput.click()}>
					<Icon name="file" size={16} />{m.app_data_choose_save()}
				</Button>
				{#if fileName}<bdi>{fileName}</bdi>{/if}
			</div>

			{#if importError}
				<div role="alert" class="error-message" transition:pop={{ duration: 200, y: 6 }}>
					<Icon name="warning" size={16} />
					{importError}
				</div>
			{/if}

			{#if importSuccess}
				<div class="success-message" transition:pop={{ duration: 200, y: 6 }}>
					<Icon name="check" size={16} />
					{m.app_data_imported({ imported: importSuccess.imported.toLocaleString(getLocale()) })}
					{#if importSuccess.skipped > 0}
						{m.app_data_skipped({ skipped: importSuccess.skipped.toLocaleString(getLocale()) })}
					{/if}
					{m.app_data_reloading()}
				</div>
			{/if}

			{#if importPreview && !importSuccess}
				<div class="import-preview" transition:slideOpen>
					<div class="preview-header">
						<Icon name="file" size={16} />
						<span>{m.app_data_preview_title()}</span>
					</div>
					{#if choices.length > 1}
						<LegacySelector names={choices.map(choice => getSaveFilePreview(choice).characterName)}
							bind:value={() => member, next => { member = next ?? 0; confirmName = ''; }} />
					{/if}
					<div class="preview-details">
						<div class="preview-row">
							<span class="label">{m.app_data_exported()}</span>
							<span class="value">{appDateTime(importPreview.exportedAt)}</span>
						</div>
						<div class="preview-row">
							<span class="label">{m.app_data_character()}</span>
							<span class="value">{importPreview.characterName || m.app_data_unknown()}</span>
						</div>
						<div class="preview-row">
							<span class="label">{m.app_data_records()}</span>
							<span class="value">
								{m.app_data_facts_messages({ facts: importPreview.counts.facts.toLocaleString(getLocale()), messages: importPreview.counts.conversationTurns.toLocaleString(getLocale()) })}
							</span>
						</div>
					</div>

					<div class="import-mode">
						{#if profilesEnabled}
							<label class="mode-option">
								<input type="radio" bind:group={importMode} onchange={() => confirmName = ''} value="new" />
								<span class="mode-label">{m.app_profile_import()}</span>
								<span class="mode-description">{m.app_profile_import_hint()}</span>
							</label>
						{/if}
						<label class="mode-option">
							<input type="radio" bind:group={importMode} onchange={() => confirmName = ''} value="replace" />
							<span class="mode-label">{m.app_data_replace()}</span>
							<span class="mode-description">{profilesEnabled ? m.app_profile_replace_detail() : m.app_data_replace_description()}</span>
						</label>
						<label class="mode-option">
							<input type="radio" bind:group={importMode} onchange={() => confirmName = ''} value="merge" />
							<span class="mode-label">{m.app_data_merge()}</span>
							<span class="mode-description">{m.app_data_merge_description()}</span>
						</label>
					</div>

					{#if profilesEnabled && importMode !== 'new'}
						<label class="target-name">{m.app_profile_confirm_target({ name: active })}<input class="settings-field" autocomplete="off" bind:value={confirmName} /></label>
					{/if}
					<div class="import-actions">
						<Button variant="secondary" onclick={cancelImport}>
							{#snippet children()}{m.app_data_cancel()}{/snippet}
						</Button>
						<Button onclick={handleImport} disabled={isImporting || (profilesEnabled && importMode !== 'new' && confirmName !== active)}>
							{#snippet children()}
								{#if isImporting}
									{m.app_data_importing()}
								{:else}
									<Icon name="upload" size={16} />
									{m.app_data_import()}
								{/if}
							{/snippet}
						</Button>
					</div>
				</div>
			{/if}
		</SettingsSection>

		<!-- Clear Data -->
		<SettingsSection title={profilesEnabled ? m.app_profile_reset({ name: active }) : m.app_data_clear_title()} description={profilesEnabled ? m.app_profile_reset_hint() : m.app_data_clear_description()}>

			{#if showClearConfirm}
				<div class="confirm-message" transition:pop={{ duration: 200, y: 6 }}>
					<Icon name="warning" size={16} />
					{profilesEnabled ? m.app_profile_reset_confirm({ name: active }) : m.app_data_clear_confirm()}
				</div>
				{#if profilesEnabled}
					<input class="settings-field" aria-label={m.app_profile_label()} autocomplete="off" bind:value={clearName} />
				{/if}
				{#if clearError}<p role="alert">{clearError}</p>{/if}
				<div class="confirm-actions">
					<Button variant="secondary" onclick={() => (showClearConfirm = false)}>
						{#snippet children()}{m.app_data_cancel()}{/snippet}
					</Button>
					<Button variant="danger" onclick={handleClear} disabled={isClearing || (profilesEnabled && clearName !== active)}>
						{#snippet children()}
							{#if isClearing}
								{m.app_data_clearing()}
							{:else}
								{profilesEnabled ? m.app_profile_reset({ name: active }) : m.app_data_delete_everything()}
							{/if}
						{/snippet}
					</Button>
				</div>
			{:else}
				<Button variant="danger" onclick={handleClear}>
					{#snippet children()}
						<Icon name="trash" size={16} />
						{profilesEnabled ? m.app_profile_reset({ name: active }) : m.app_data_clear_title()}
					{/snippet}
				</Button>
			{/if}
		</SettingsSection>
	</div>
</div>

<style>
	.target-name { display: grid; gap: 8px; font-size: 13px; overflow-wrap: anywhere; }
	.data-management { display: flex; flex-direction: column; gap: 28px; min-width: 0; overflow-wrap: anywhere; }
	.file-choice { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 13px; color: var(--text-secondary); }
	.data-management :global(.btn) { max-width: 100%; white-space: normal; height: auto; overflow-wrap: anywhere; }

	.actions { display: flex; flex-direction: column; gap: 24px; }

	.error-message {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.875rem 1rem;
		background: var(--color-error-bg);
		border-radius: var(--radius-md);
		color: var(--text-primary);
		font-size: 0.875rem;
		margin-bottom: 1rem;
	}

	.error-message :global(svg) {
		color: var(--color-error);
		flex-shrink: 0;
	}

	.success-message {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.875rem 1rem;
		background: color-mix(in srgb, var(--color-success) 10%, transparent);
		border-radius: var(--radius-md);
		color: var(--text-primary);
		font-size: 0.875rem;
		margin-bottom: 1rem;
	}

	.success-message :global(svg) {
		color: var(--color-success);
		flex-shrink: 0;
	}

	.import-preview {
		background: var(--bg-secondary);
		border-radius: var(--radius-md);
		padding: 1rem;
		margin-bottom: 1rem;
	}

	.preview-header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-weight: 600;
		color: var(--accent-text);
		margin-bottom: 0.75rem;
	}

	.preview-details {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}

	.preview-row {
		display: flex;
		gap: 0.5rem;
		font-size: 0.875rem;
	}

	.preview-row .label {
		color: var(--text-tertiary);
		min-width: 80px;
	}

	.preview-row .value {
		color: var(--text-secondary);
	}

	.import-mode {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	.mode-option {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		grid-template-rows: auto auto;
		gap: 0.25rem 0.75rem;
		cursor: pointer;
		padding: 0.75rem;
		border: 1px solid var(--border-light);
		background: var(--bg-primary);
		border-radius: var(--radius-md);
		transition: background 0.15s ease, border-color 0.15s ease;
	}

	.mode-option:hover {
		background: color-mix(in srgb, var(--bg-primary), var(--text-primary) 4%);
	}

	.mode-option:has(input:checked) {
		background: var(--control-selected);
		border-color: transparent;
	}

	.mode-option input {
		grid-row: span 2;
		margin: 0;
		margin-top: 0.25rem;
		accent-color: var(--accent);
	}

	.mode-label {
		font-weight: 500;
		color: var(--text-primary);
	}

	.mode-description {
		font-size: 0.8rem;
		color: var(--text-tertiary);
	}

	.import-actions {
		flex-wrap: wrap;
		display: flex;
		gap: 0.75rem;
		justify-content: flex-end;
	}

	.confirm-message {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.875rem 1rem;
		background: color-mix(in srgb, var(--color-warning) 12%, transparent);
		border-radius: var(--radius-md);
		color: var(--text-primary);
		font-size: 0.875rem;
		margin-bottom: 1rem;
	}

	.confirm-message :global(svg) {
		color: var(--color-warning);
		flex-shrink: 0;
	}

	.confirm-actions {
		flex-wrap: wrap;
		display: flex;
		gap: 0.75rem;
	}

</style>
