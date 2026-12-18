<script lang="ts">
	import { Dialog } from 'bits-ui';
	import Button from '$lib/components/ui/Button.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import Switch from '$lib/components/ui/Switch.svelte';
	import VrmUploader from '$lib/components/vrm/VrmUploader.svelte';
	import { m } from '$lib/paraglide/messages';
	import { namePrefix } from '$lib/utils/name-prefix';
	import { isQuotaError } from '$lib/services/storage/quota';
	import { vrmGalleryStore } from '$lib/stores/vrm-gallery.svelte';
	import { wardrobeStore as wardrobe } from '$lib/stores/wardrobe.svelte';
	import type { Look } from '$lib/stores/wardrobe-data';

	const base = $derived(vrmGalleryStore.getActiveModel());
	const looks = $derived(wardrobe.group);
	const active = $derived(looks.find(look => look.id === wardrobe.active));
	let expanded = $state(false);
	let open = $state(false);
	let editing = $state.raw<Look>();
	let removing = $state(false);
	let pending = $state(false);
	let error = $state('');
	let file = $state.raw<File>();
	let name = $state('');
	let description = $state('');
	let toneHint = $state('');
	let enabled = $state(false);
	let trigger: HTMLElement | undefined;
	let addButton = $state<HTMLButtonElement>();
	let editor = $state<HTMLDivElement | null>(null);

	$effect(() => {
		if (open && error && editor) editor.scrollTop = editor.scrollHeight;
	});

	function show(event: MouseEvent, look?: Look) {
		trigger = event.currentTarget as HTMLElement;
		editing = look;
		removing = !!look?.deleting;
		error = '';
		file = undefined;
		name = look?.name ?? '';
		description = look?.description ?? '';
		toneHint = look?.toneHint ?? '';
		enabled = look?.enabled ?? false;
		open = true;
	}

	async function run(work: () => Promise<void>) {
		if (pending) return;
		pending = true;
		error = '';
		try {
			await work();
		} catch (e) {
			const messages: string[] = [m.app_look_invalid(), m.app_look_bones(), m.app_look_face(), m.app_look_external(), m.app_look_unavailable(), m.app_profile_remove_failed()];
			error = isQuotaError(e) ? m.app_storage_full()
				: e instanceof Error && messages.includes(e.message) ? e.message : m.app_look_save_failed();
		} finally {
			pending = false;
		}
	}

	function save(event: SubmitEvent) {
		event.preventDefault();
		void run(async () => {
			if (!base) return;
			const details = { name: name.trim(), description: description.trim(), toneHint: toneHint.trim(), enabled };
			if (editing && removing) {
				await wardrobe.remove(editing.id);
			} else if (editing) {
				await wardrobe.edit(editing.id, details);
			} else if (file) {
				await wardrobe.add(file, details, base.id);
			} else return;
			expanded = true;
			open = false;
		});
	}
</script>

{#snippet appearance(id: string, label: string, preview?: string, look?: Look & { missing: boolean })}
	{@const worn = wardrobe.active === id}
	<div class="look" class:worn>
		<div class="portrait">
			{#if preview}<img src={preview} alt="" />{:else}<Icon name="user" size={20} />{/if}
		</div>
		<div class="info">
			<bdi class="setting-label">{label}</bdi>
			{#if look}
				{#if look.description}<bdi class="setting-desc">{look.description}</bdi>{/if}
				<span class="setting-desc">{look.deleting ? m.app_profile_remove_failed() : look.missing ? m.app_look_missing() : look.enabled ? m.app_look_enabled() : m.app_look_private()}</span>
				{#if look.heightWarning}<span class="setting-desc">{m.app_look_height()}</span>{/if}
			{/if}
		</div>
		<div class="actions">
			{#if look?.deleting}
				<Button size="sm" variant="secondary" aria-label={m.app_profile_delete_title({ name: label })}
					disabled={pending} onclick={(event: MouseEvent) => show(event, look)}>{m.app_set_delete()}</Button>
			{:else}
				<Button size="sm" variant={worn ? 'ghost' : 'secondary'} aria-label={m.app_look_select({ name: label })}
					aria-pressed={worn} disabled={worn || pending || look?.missing} onclick={() => run(() => wardrobe.wear(id))}>
					{#if worn}<Icon name="check" size={14} />{m.app_look_worn()}{:else}{m.app_look_wear()}{/if}
				</Button>
				{#if look}
					<Button class="btn-icon" variant="ghost" aria-label={m.app_look_edit({ name: label })} onclick={(event: MouseEvent) => show(event, look)}>
						<Icon name="pencil" size={15} />
					</Button>
				{/if}
			{/if}
		</div>
	</div>
{/snippet}

{#if base}
	<div class="wardrobe">
		<div class="heading">
			<button type="button" class="disclosure" aria-expanded={expanded} aria-controls="avatar-looks" onclick={() => expanded = !expanded}>
				<Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={16}/>
				<span class="setting-label">{m.app_look_title()}</span>
				<bdi class="setting-desc">{active?.name ?? base.name}</bdi>
			</button>
			<button type="button" class="btn btn-secondary btn-sm" disabled={pending || wardrobe.unreadable}
				bind:this={addButton} onclick={event => show(event)}>
				<Icon name="plus" size={15} />{m.app_look_add()}
			</button>
		</div>
		{#if wardrobe.unreadable}<p role="alert">{m.app_look_unreadable()}</p>{/if}
		<div id="avatar-looks" hidden={!expanded}>
			<p class="setting-desc">{m.app_look_intro()}</p>
			{#if looks.length}
				{@render appearance('base', m.app_look_base(), base.previewUrl)}
				{#each looks as look (look.id)}
					{@render appearance(look.id, look.name, look.preview, look)}
				{/each}
				<div class="setting-row cooldown">
					<div class="setting-info">
						<label class="setting-label" for="look-delay">{m.app_look_cooldown()}</label>
						<p class="setting-desc" id="look-delay-description">{m.app_look_cooldown_detail()}</p>
					</div>
					<input id="look-delay" class="settings-field" type="number" min="0" max="99" step="1" required
						aria-describedby="look-delay-description" value={wardrobe.cooldown} disabled={pending}
						onchange={event => {
							const input = event.currentTarget;
							const value = input.valueAsNumber;
							if (!input.validity.valid) { input.value = String(wardrobe.cooldown); return; }
							void run(() => wardrobe.setCooldown(value)).then(() => input.value = String(wardrobe.cooldown));
						}} />
				</div>
			{/if}
		</div>
		{#if error && !open}<p role="alert">{error}</p>{/if}
	</div>

	<Dialog.Root {open} onOpenChange={value => {
		if (!pending) { open = value; error = ''; }
	}}>
		<Dialog.Portal>
			<Dialog.Overlay class="ui-dialog-backdrop" />
			<Dialog.Content bind:ref={editor} class="ui-dialog wardrobe-editor" onCloseAutoFocus={event => {
				event.preventDefault();
				(trigger?.isConnected ? trigger : addButton)?.focus();
			}}>
				<form onsubmit={save}>
					<header>
						<Dialog.Title class="title">
							{removing ? m.app_look_delete() : editing ? m.app_look_edit({ name: editing.name }) : m.app_look_new({ name: base.name })}
						</Dialog.Title>
						<Dialog.Close type="button" class="btn btn-ghost btn-icon" disabled={pending} aria-label={m.app_ui_close()}>
							<Icon name="x" size={16} />
						</Dialog.Close>
					</header>
					{#if removing && editing}
						<Dialog.Description class="copy">{m.app_look_confirm({ name: editing.name })}</Dialog.Description>
					{:else}
						<Dialog.Description class="copy">{editing ? m.app_look_for({ name: base.name }) : m.app_look_intro()}</Dialog.Description>
						{#if !editing}
							{#if file}
								<div class="chosen">
									<Icon name="upload" size={16} />
									<bdi>{file.name}</bdi>
									<Button type="button" variant="ghost" class="btn-icon" disabled={pending}
										aria-label={m.app_ui_close()} onclick={() => { file = undefined; error = ''; }}><Icon name="x" size={15} /></Button>
								</div>
							{:else}
								<VrmUploader onUpload={input => {
									file = input;
									if (!name.trim()) name = namePrefix(input.name.replace(/\.vrm$/i, ''));
								}} />
							{/if}
						{/if}
						<label>{m.app_look_name()}
							<input class="settings-field" required autocomplete="off" maxlength="64" dir="auto" bind:value={name} disabled={pending} />
						</label>
						<label>{m.app_look_description()}
							<textarea class="settings-field" rows="2" maxlength="240" dir="auto"
								placeholder={m.app_look_description_example()} bind:value={description} disabled={pending}></textarea>
						</label>
						<label>{m.app_look_tone()}
							<input class="settings-field" autocomplete="off" maxlength="100" dir="auto"
								placeholder={m.app_look_tone_example()} bind:value={toneHint} disabled={pending} />
						</label>
						<div>
							<div class="permission">
								<label for="look-enabled">{m.app_look_enable()}</label>
								<Switch id="look-enabled" label={m.app_look_enable()} checked={enabled} onchange={value => enabled = value} disabled={pending} />
							</div>
							<p>{m.app_look_consent()}</p>
						</div>
					{/if}
					{#if error}<p role="alert">{error}</p>{/if}
					<footer>
						{#if editing && !removing}
							<Button type="button" class="remove" variant="ghost" disabled={pending} onclick={() => { error = ''; removing = true; }}>
								<Icon name="trash" size={15} />{m.app_look_delete()}
							</Button>
						{/if}
						<Dialog.Close type="button" class="btn btn-ghost" disabled={pending}>{m.app_data_cancel()}</Dialog.Close>
						{#if removing}
							<Button type="submit" variant="danger" disabled={pending}>{m.app_set_delete()}</Button>
						{:else}
							<Button type="submit" disabled={pending || !name.trim() || (!editing && !file)}>
								{pending && !editing ? m.app_look_saving() : m.app_look_save()}
							</Button>
						{/if}
					</footer>
				</form>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
{/if}

<style>
	.wardrobe { margin-top: 16px; }
	.heading, .disclosure, header, .permission, footer, .chosen, .actions { display: flex; align-items: center; gap: 8px; }
	.heading, .permission, header { justify-content: space-between; }
	.disclosure { flex: 1; min-width: 0; min-height: 36px; border-radius: var(--radius-control); cursor: pointer; text-align: start; }
	.disclosure bdi { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.disclosure:hover { background: var(--control-hover); }
	.look { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 10px; margin-top: 6px; border-radius: var(--radius-panel); }
	.worn { background: var(--control-selected); }
	.portrait { flex: none; display: grid; place-items: center; width: 48px; height: 48px; overflow: hidden; background: var(--control-bg); border-radius: var(--radius-control); }
	img { width: 100%; height: 100%; object-fit: cover; }
	.info { flex: 1 1 110px; min-width: 0; display: grid; gap: 3px; overflow-wrap: anywhere; }
	.actions { margin-inline-start: auto; gap: 4px; }
	.cooldown input { width: 72px; }
	:global(.wardrobe-editor) { --dialog-width: 460px; }
	form { display: grid; grid-template-columns: minmax(0,1fr); gap: 14px; padding: 20px; font-size: 14px; overflow-wrap: anywhere; }
	form :global(.title) { font-size: 18px; font-weight: 600; min-width: 0; }
	form :global(.uploader) { min-height: 110px; aspect-ratio: auto; padding: 12px; }
	label { display: grid; gap: 6px; min-width: 0; }
	.chosen { background: var(--control-bg); border-radius: var(--radius-control); padding: 6px 8px 6px 12px; }
	.chosen bdi { flex: 1; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	p, form :global(.copy) { color: var(--text-secondary); font-size: 13px; line-height: 1.45; margin-top: 4px; }
	form :global(.copy) { margin-top: -8px; }
	footer { flex-wrap: wrap; justify-content: flex-end; }
	footer :global(.remove) { margin-inline-end: auto; color: var(--color-error-text); }
	[role=alert] { color: var(--color-error-text); background: var(--color-error-bg); padding: 8px; border-radius: var(--radius-control); }
</style>
