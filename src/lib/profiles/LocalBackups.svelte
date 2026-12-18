<script lang="ts">
	import { onMount } from 'svelte';
	import LegacySelector from './LegacySelector.svelte';
	import RestoredReminders from './RestoredReminders.svelte';
	import { Dialog } from 'bits-ui';
	import { m } from '$lib/paraglide/messages';
	import { appDateTime, appFileSize } from '$lib/utils/app-format';
	import SettingsSection from '$lib/components/settings/SettingsSection.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import Icon from '$lib/components/ui/Icon.svelte';
	import { listBackups, removeBackup, type Snapshot } from './backup';
	import { availableName } from './catalog';
	import { profileError, profileManager } from './manager.svelte';

	const selections = $state<Record<string, number>>({});
	let copies = $state.raw<Snapshot[]>([]);
	let deleting = $state.raw<Snapshot>();
	let unreadable = $state(false);
	let error = $state('');
	let success = $state(false);
	let ready = $state(false);

	async function refresh() {
		try {
			const result = await listBackups();
			copies = result.backups;
			unreadable = result.unreadable;
		} catch { unreadable = true; }
		ready = true;
	}
	onMount(() => { void refresh(); });

	async function run(work: () => Promise<void>) {
		success = false;
		error = '';
		try {
			await work();
			await refresh();
		} catch (e) { error = profileError(e); }
	}
</script>

<RestoredReminders />

<SettingsSection title={m.app_profile_backups()} description={m.app_profile_backup_hint()}>
	{#snippet actions()}
		<Button variant="secondary" onclick={() => run(async () => {
			await profileManager.backup();
			success = true;
		})}>
			<Icon name="database" size={15} />
			<span class="truncate" title={m.app_profile_backup_now({ name: profileManager.active.name })}>{m.app_profile_backup_now({ name: profileManager.active.name })}</span>
		</Button>
	{/snippet}
	{#if unreadable}<p role="alert">{m.app_profile_backup_damaged()}</p>{/if}
	{#if ready && !copies.length && !unreadable}<p class="setting-desc">{m.app_profile_empty_backups()}</p>{/if}
	{#each copies as copy (copy.id)}
		{@const member = selections[copy.id] ?? 0}
		<div class="setting-row">
			<div class="setting-info">
				<bdi class="setting-label">{copy.profile.name}</bdi>
				{#if copy.personas}
					<LegacySelector names={copy.personas.map(p => p.name)} bind:value={selections[copy.id]} />
				{/if}
				<span class="setting-desc">{appDateTime(copy.createdAt)} · {appFileSize(copy.bytes)}</span>
			</div>
			<div class="buttons">
				<Button variant="secondary" onclick={() => run(() => profileManager.create({
					name: availableName(m.app_profile_copy({ name: copy.personas?.[member]?.name ?? copy.profile.name }), profileManager.profiles),
					backup: copy.id, member
				}))}>{m.app_profile_restoring()}</Button>
				<Button variant="ghost" class="btn-icon" aria-label={m.app_profile_delete_backup()} onclick={() => deleting = copy}>
					<Icon name="trash" size={15}/>
				</Button>
			</div>
		</div>
	{/each}
	{#if success}<p role="status">{m.app_profile_backup_verified()}</p>{/if}
	{#if error}<p role="alert">{error}</p>{/if}
</SettingsSection>

<Dialog.Root open={!!deleting} onOpenChange={open => { if (!open) deleting = undefined; }}>
	<Dialog.Portal>
		<Dialog.Overlay class="ui-dialog-backdrop" />
		<Dialog.Content class="ui-dialog">
			{#if deleting}
				{@const copy = deleting}
				<div class="confirm">
					<Dialog.Title>{m.app_profile_delete_backup()}</Dialog.Title>
					<bdi>{copy.profile.name} · {appDateTime(copy.createdAt)}</bdi>
					<Dialog.Description class="setting-desc">{m.app_profile_delete_backup_detail()}</Dialog.Description>
					<div class="buttons">
						<Dialog.Close class="btn btn-secondary">{m.app_data_cancel()}</Dialog.Close>
						<Button variant="danger" onclick={() => {
							deleting = undefined;
							void run(() => removeBackup(copy.id));
						}}>{m.app_set_delete()}</Button>
					</div>
				</div>
			{/if}
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<style>
	.buttons { display: flex; justify-content: end; align-items: center; flex-wrap: wrap; gap: 6px; }
	.truncate { max-width: min(260px, 68vw); overflow: hidden; text-overflow: ellipsis; }
	.setting-label { overflow-wrap: anywhere; }
	.confirm { padding: 20px; font-size: 14px; display: grid; gap: 12px; overflow-wrap: anywhere; }
	[role=alert] { color: var(--color-error-text); font-size: 13px; }
	[role=status] { color: var(--text-secondary); font-size: 13px; }
</style>
