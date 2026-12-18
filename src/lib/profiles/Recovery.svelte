<script lang="ts">
	import '../../app.css';
	import { onMount } from 'svelte';
	import { m } from '$lib/paraglide/messages';
	import { DIRECTORY_SIGNAL } from '$lib/db/storage-inventory';
	import { listBackups, type Snapshot } from './backup';
	import { confirmRecovery, recoveryOptions } from './directory';
	import { discardProfile, stageProfile } from './data';
	import { availableName, type Profile } from './catalog';

	let options = $state.raw<Awaited<ReturnType<typeof recoveryOptions>>>();
	let backups = $state.raw<Snapshot[]>([]);
	let failed = $state(false);
	let busy = $state(false);
	let ready = $state(false);

	onMount(() => {
		const updated = (event: StorageEvent) => {
			if (event.key === DIRECTORY_SIGNAL) location.reload();
		};
		window.addEventListener('storage', updated);
		void recoveryOptions(m.app_profile_original()).then(async data => {
			options = data;
			const result = await listBackups();
			backups = result.backups;
			failed = result.unreadable;
		}).catch(() => { failed = true; }).finally(() => { ready = true; });
		return () => window.removeEventListener('storage', updated);
	});

	async function recover(item: Profile | Snapshot | 'fresh') {
		if (busy || !options) return;
		busy = true;
		let staged: Profile | undefined;
		try {
			if (item === 'fresh') {
				staged = await stageProfile({
					name: availableName('Utsuwa', options.profiles),
					mode: 'companion', avatar: 'default-sample-b'
				});
				await confirmRecovery(options, staged);
			} else if ('entries' in item) {
				staged = await stageProfile({
					name: availableName(m.app_profile_copy({ name: item.profile.name }), options.profiles),
					backup: item.id
				});
				await confirmRecovery(options, staged);
			} else {
				await confirmRecovery(options, item);
			}
		} catch {
			if (staged) await discardProfile(staged.id).catch(() => {});
			failed = true;
			busy = false;
			return;
		}
		location.reload();
	}
</script>

<main class="app">
	<section>
		<h1>{m.app_profile_recovery()}</h1>
		<p>{m.app_profile_recovery_desc()}</p>
		{#if failed}<p role="alert">{m.app_profile_backup_damaged()}</p>{/if}
		<button class="btn btn-primary" disabled={busy} onclick={() => location.reload()}>{m.app_profile_retry()}</button>
		{#each options?.available ?? [] as profile}
			<button class="btn btn-secondary" disabled={busy} onclick={() => recover(profile)}>{m.app_profile_open({ name: profile.name })}</button>
		{/each}
		{#if ready && options && !options.available.length && !backups.length}
			<p>{m.app_profile_separate_detail()}</p>
			<button class="btn btn-secondary" disabled={busy} onclick={() => recover('fresh')}>{m.app_profile_separate()}</button>
		{/if}
		{#each backups as backup}
			<p>{backup.profile.name} · {new Date(backup.createdAt).toLocaleString()}</p>
			<button class="btn btn-secondary" disabled={busy} onclick={() => recover(backup)}>{m.app_profile_restoring()}</button>
		{/each}
	</section>
</main>

<style>
	.app { min-height: 100dvh; padding: 24px; background: var(--bg-page); color: var(--text-primary); display: grid; place-items: center; }
	section { display: grid; gap: 12px; max-width: 420px; }
	h1 { font-size: 20px; font-weight: 600; }
	p { font-size: 14px; color: var(--text-secondary); overflow-wrap: anywhere; }
	[role=alert] { color: var(--color-error-text); }
</style>
