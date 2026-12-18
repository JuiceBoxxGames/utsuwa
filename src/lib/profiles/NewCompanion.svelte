<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { m } from '$lib/paraglide/messages';
	import Button from '$lib/components/ui/Button.svelte';
	import Select from '$lib/components/ui/Select.svelte';
	import SegmentedControl from '$lib/components/ui/SegmentedControl.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import { LLM_PROVIDERS } from '$lib/services/providers/registry';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { vrmGalleryStore } from '$lib/stores/vrm-gallery.svelte';
	import { profileManager, profileError } from './manager.svelte';
	import { SwitchFailure } from './coordination';
	import type { AppMode } from '$lib/types/character';

	let nameInput: HTMLInputElement;
	let duplicate = $state(false);
	let footer = $state<HTMLElement>();
	let name = $state('');
	let mode = $state<AppMode>('companion');
	let avatar = $state('default-sample-b');
	let reuse = $state(false);
	let selected = $state('');
	let error = $state('');
	const models = $derived(vrmGalleryStore.models.filter(model => model.isDefault));
	const configured = $derived(settingsStore.getConfiguredProviders('llm'));
	const providers = $derived(LLM_PROVIDERS.filter(provider => configured.includes(provider.id)));
	const provider = $derived(providers.find(p => p.id === selected) ?? providers[0]);
	const connection = $derived(provider ? settingsStore.getProviderConfig(provider.id) : {});
	const endpoint = $derived.by(() => {
		try {
			// A custom URL can contain credentials, query parameters or path tokens.
			return new URL(connection.baseUrl || provider?.defaultBaseUrl || '').host;
		} catch { return ''; }
	});

	$effect(() => {
		if (duplicate && nameInput) {
			nameInput.focus({ preventScroll: true });
			nameInput.scrollIntoView({ block: 'center' });
		} else if (error) footer?.scrollIntoView({ block: 'nearest' });
	});

	async function create(event: SubmitEvent) {
		event.preventDefault();
		error = '';
		try {
			await profileManager.create({
				name: name.trim(), avatar, mode,
				provider: reuse && provider ? { id: provider.id, apiKey: connection.apiKey, baseUrl: connection.baseUrl } : undefined
			});
		} catch (e) {
			if (e instanceof SwitchFailure && e.kind === 'name') duplicate = true;
			else error = profileError(e);
		}
	}
</script>

<Dialog.Root onOpenChange={open => {
	if (!open) return;
	name = ''; duplicate = false; mode = 'companion'; avatar = 'default-sample-b'; reuse = false; selected = ''; error = '';
}}>
	<Dialog.Trigger class="btn btn-primary"><Icon name="plus" size={15}/>{m.app_profile_add()}</Dialog.Trigger>
	<Dialog.Portal>
		<Dialog.Overlay class="ui-dialog-backdrop" />
		<Dialog.Content class="ui-dialog new-companion" onOpenAutoFocus={event => {
			// The default action focuses Close on the next frame, which can
			// interrupt someone who has already started typing a name.
			event.preventDefault();
			nameInput.focus({ preventScroll: true });
		}}>
			<form onsubmit={create}>
				<header>
					<Dialog.Title class="title">{m.app_profile_new()}</Dialog.Title>
					<Dialog.Close class="btn btn-ghost btn-icon" aria-label={m.app_ui_close()}><Icon name="x" size={16}/></Dialog.Close>
				</header>
				<Dialog.Description class="description">{profileManager.profiles.length === 1 ? m.app_profile_new_detail() : m.app_profile_existing_detail()}</Dialog.Description>
				<label class="field">{m.app_profile_label()}
					<input bind:this={nameInput} class="settings-field" required maxlength="64" dir="auto" autocomplete="off"
						bind:value={name} oninput={() => duplicate = false} aria-invalid={duplicate}
						aria-describedby={duplicate ? 'companion-name-error' : undefined} />
				</label>
				{#if duplicate}<p id="companion-name-error" role="alert">{m.app_profile_duplicate()}</p>{/if}
				<fieldset>
					<legend>{m.app_set_avatar()}</legend>
					<div class="avatars">
						{#each models as model (model.id)}
							<button type="button" class="avatar" aria-pressed={avatar === model.id} onclick={() => avatar = model.id}>
								{#if model.previewUrl}<img src={model.previewUrl} alt="" />{:else}<Icon name="user" size={32} />{/if}
								{model.name}
								{#if avatar === model.id}<span class="check"><Icon name="check" size={12} /></span>{/if}
							</button>
						{/each}
					</div>
					<p>{m.app_profile_setup_later()}</p>
				</fieldset>
				<div class="mode">
					<span>{m.app_set_app_mode()}</span>
					<SegmentedControl label={m.app_set_app_mode()} value={mode} onchange={v => mode = v}
						options={[{ value: 'companion', label: m.app_set_mode_companion(), icon: 'sparkles' }, { value: 'dating_sim', label: m.app_set_mode_dating(), icon: 'heart' }]} compact />
				</div>
				<fieldset>
					<legend>{m.app_profile_provider()}</legend>
					{#if providers.length}
						<label class="option"><input type="radio" bind:group={reuse} value={false} />{m.app_profile_fresh()}</label>
						<label class="option"><input type="radio" bind:group={reuse} value={true} />{m.app_profile_reuse()}</label>
					{/if}
					{#if providers.length && reuse}
						<Select label={m.app_profile_connection()} value={provider.id} onchange={id => selected = id}
							options={providers.map(p => ({ value: p.id, label: p.name }))} />
						{#if endpoint}<p>{endpoint}</p>{/if}
						<p>{m.app_profile_connection_hint()}</p>
					{:else}<p>{m.app_profile_fresh_hint()}</p>{/if}
				</fieldset>
				{#if error}<p role="alert">{error}</p>{/if}
				<footer bind:this={footer}>
					<Dialog.Close type="button" class="btn btn-ghost">{m.app_data_cancel()}</Dialog.Close>
					<Button type="submit" disabled={!name.trim() || profileManager.busy}>{m.app_profile_create()}</Button>
				</footer>
			</form>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<style>
	:global(.new-companion) { --dialog-width: 460px; }
	form { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; padding: 20px; font-size: 14px; min-width: 0; }
	header, .mode, footer { display: flex; align-items: center; gap: 8px; justify-content: space-between; flex-wrap: wrap; }
	header :global(.title) { font-size: 18px; font-weight: 600; }
	:global(.new-companion .description) { margin-top: -10px; }
	p, :global(.new-companion .description) { font-size: 13px; color: var(--text-secondary); line-height: 1.45; overflow-wrap: anywhere; }
	p { margin: 6px 0 0; }
	.field, fieldset { display: grid; gap: 6px; min-width: 0; }
	legend { margin-bottom: 6px; }
	.avatars { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
	.avatar { display: grid; position: relative; place-items: center; gap: 6px; min-height: 80px; background: var(--control-bg); border-radius: var(--radius-panel); padding: 8px; cursor: pointer; }
	.avatar:hover { background: var(--control-hover); }
	.avatar[aria-pressed=true] { background: var(--control-selected); }
	.avatar img { width: 64px; aspect-ratio: 1; object-fit: cover; border-radius: var(--radius-control); }
	.check { display: grid; place-items: center; position: absolute; right: 6px; top: 6px; width: 18px; height: 18px; border-radius: 50%; background: var(--accent); color: var(--accent-contrast); }
	.option { display: flex; gap: 8px; align-items: center; min-height: 28px; cursor: pointer; }
	p[role=alert] { color: var(--color-error-text); }
	#companion-name-error { margin-top: -10px; }
	footer { justify-content: flex-end; scroll-margin-block: 16px; }
</style>
