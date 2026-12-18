<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { m } from '$lib/paraglide/messages';
	import SettingsSection from '$lib/components/settings/SettingsSection.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import NewCompanion from './NewCompanion.svelte';
	import ProfilePortrait from './ProfilePortrait.svelte';
	import { localPath } from '$lib/config/links';
	import { modulesStore } from '$lib/stores/modules.svelte';
	import { profileManager, profileError } from './manager.svelte';
	import { ORIGINAL, type Profile, type ManageProfile } from './catalog';

	let editing = $state.raw<Profile>();
	let name = $state('');
	let deleting = $state(false);
	let error = $state('');
	const needsChat = $derived(!profileManager.original && (!modulesStore.isModuleEnabled('consciousness')
		|| !modulesStore.isModuleConfigured('consciousness')));
	const archived = $derived(profileManager.profiles.filter(p => p.archived));
	async function change(command: ManageProfile) {
		error = '';
		try { await profileManager.change(command); editing = undefined; }
		catch (e) { error = profileError(e); }
	}
	function edit(profile: Profile, remove = false) {
		error = '';
		editing = profile;
		deleting = remove;
		name = remove ? '' : profile.name;
	}
</script>

<SettingsSection title={m.app_profile_title()}>
	{#snippet actions()}<NewCompanion />{/snippet}
	<div class="companions">
		{#each profileManager.visible as profile (profile.id)}
			{@const active = profile.id === profileManager.active.id}
			<div class="companion">
				<ProfilePortrait {profile} {active} />
				<div class="identity">
					<bdi title={profile.name}>{profile.name}</bdi>
					{#if active && needsChat}
						<a class="setup" href={localPath('app', '/settings/llm')}>{m.app_profile_setup_chat()} <Icon name="arrow-right" size={13}/></a>
					{:else if active}
						<span class="setting-desc">{m.app_profile_where()}</span>
					{/if}
				</div>
				{#if active}
					<span class="active"><Icon name="check" size={15}/>{m.app_profile_active()}</span>
				{:else}
					<Button variant="secondary" aria-label={m.app_profile_switch_to({ name: profile.name })} onclick={() => change({ type: 'activate', id: profile.id })}>{m.app_profile_switch()}</Button>
				{/if}
				<Button variant="ghost" class="btn-icon" aria-label={m.app_profile_edit({ name: profile.name })} onclick={() => edit(profile)}>
					<Icon name="pencil" size={15}/>
				</Button>
			</div>
		{/each}
		{#if archived.length}
			<details>
				<summary>{m.app_profile_archived()} ({archived.length})</summary>
				{#each archived as profile (profile.id)}
					<div class="companion">
						{#if !profile.blocked}<ProfilePortrait {profile} size={32} />{/if}
						<div class="identity">
							<bdi>{profile.name}</bdi>
							{#if profile.blocked}
								<span class="setting-desc">{profile.blocked === 'deleting' ? m.app_profile_remove_failed() : m.app_profile_interrupted()}</span>
							{/if}
						</div>
						{#if !profile.blocked}
							<Button variant="secondary" onclick={() => change({ type: 'restore', id: profile.id })}>{m.app_profile_restore()}</Button>
						{/if}
						{#if profile.id !== ORIGINAL}
							<Button variant="ghost" class="btn-icon" aria-label={m.app_profile_delete_title({ name: profile.name })} onclick={() => edit(profile, true)}><Icon name="trash" size={15}/></Button>
						{/if}
					</div>
				{/each}
			</details>
		{/if}
		{#if error && !editing}<p role="alert">{error}</p>{/if}
	</div>
</SettingsSection>

<Dialog.Root open={!!editing} onOpenChange={open => { if (!open) { editing = undefined; error = ''; } }}>
	<Dialog.Portal>
		<Dialog.Overlay class="ui-dialog-backdrop" />
		<Dialog.Content class="ui-dialog">
			{#if editing}
				{@const profile = editing}
				<form onsubmit={event => {
					event.preventDefault();
					if (deleting && name === profile.name) void change({ type: 'remove', id: profile.id });
					else if (!deleting) void change({ type: 'rename', id: profile.id, name });
				}}>
					<Dialog.Title class="title">{deleting ? m.app_profile_delete_title({ name: profile.name }) : m.app_profile_rename()}</Dialog.Title>
					<Dialog.Description class="hint">{deleting ? m.app_profile_delete_hint({ name: profile.name }) : m.app_profile_rename_hint()}</Dialog.Description>
					<label>{m.app_profile_label()}<input class="settings-field" dir="auto" maxlength={Math.max(profile.name.length, 64)} required bind:value={name} /></label>
					{#if error}<p role="alert">{error}</p>{/if}
					<footer>
						{#if !deleting && profile.id !== profileManager.active.id}
							<Button type="button" variant="secondary" onclick={() => change({ type: 'archive', id: profile.id })}>{m.app_profile_archive()}</Button>
						{/if}
						<Dialog.Close type="button" class="btn btn-ghost">{m.app_data_cancel()}</Dialog.Close>
						<Button type="submit" variant={deleting ? 'danger' : 'primary'} disabled={deleting ? name !== profile.name : !name.trim() || name.trim() === profile.name}>
							{deleting ? m.app_set_delete() : m.app_profile_rename()}
						</Button>
					</footer>
				</form>
			{/if}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<style>
	.companions { display: grid; gap: 16px; }
	.companion, footer, .active { display: flex; align-items: center; gap: 10px; }
	.identity { color: var(--text-primary); flex: 1; min-width: 0; display: grid; gap: 2px; overflow-wrap: anywhere; font-weight: 500; font-size: 14px; }
	.setup { display: inline-flex; align-items: center; gap: 4px; justify-self: start; font-size: 13px; color: var(--accent); min-height: 24px; }
	.setup:hover { text-decoration: underline; }
	.identity bdi { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
	.active { color: var(--text-primary); gap: 6px; font-size: 13px; padding: 0 8px; }
	summary { color: var(--text-secondary); font-size: 13px; cursor: pointer; }
	details .companion { margin-top: 12px; }
	form { padding: 20px; display: grid; gap: 14px; font-size: 14px; overflow-wrap: anywhere; }
	form :global(.title) { font-size: 17px; font-weight: 600; }
	form :global(.hint) { color: var(--text-secondary); font-size: 13px; }
	label { display: grid; gap: 6px; }
	footer { justify-content: end; flex-wrap: wrap; gap: 8px; }
	[role=alert] { color: var(--color-error-text); font-size: 13px; }
	@media (max-width: 480px) { .companion { gap: 6px; } .active { padding: 0; } }
</style>
