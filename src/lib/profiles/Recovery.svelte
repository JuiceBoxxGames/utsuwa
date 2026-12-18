<script lang="ts">
	import '../../app.css';
	import LegacySelector from './LegacySelector.svelte';
	import { onMount } from 'svelte';
	import { m } from '$lib/paraglide/messages';
	import { DIRECTORY_SIGNAL } from '$lib/db/storage-inventory';
	import { listBackups, type Snapshot } from './backup';
	import { confirmRecovery, conversionPending, recoveryOptions } from './directory';
	import { stageProfile } from './data';
	import { availableName, type Profile } from './catalog';

	let { sessionConflict }: { sessionConflict: boolean } = $props();
	const selections = $state<Record<string, number>>({});
	let options = $state.raw<Awaited<ReturnType<typeof recoveryOptions>>>();
	let backups = $state.raw<Snapshot[]>([]);
	let interrupted = $state(false);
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
		}).catch(async () => {
			interrupted = await conversionPending().catch(() => false);
			failed = !interrupted;
		}).finally(() => { ready = true; });
		return () => window.removeEventListener('storage', updated);
	});

	async function recover(item: Profile | Snapshot | 'fresh') {
		if (busy || !options) return;
		busy = true;
		const recovery = options;
		const publish = (profile: Profile) => confirmRecovery(recovery, profile);
		try {
			if (item === 'fresh') {
				await stageProfile({
					name: availableName('Utsuwa', options.profiles),
					mode: 'companion', avatar: 'default-sample-b'
				}, publish);
			} else if ('entries' in item) {
				const member = selections[item.id] ?? 0;
				await stageProfile({
					name: availableName(m.app_profile_copy({ name: item.personas?.[member]?.name ?? item.profile.name }), options.profiles),
					backup: item.id, member
				}, publish);
			} else {
				await confirmRecovery(options, item);
			}
		} catch {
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
		{#if sessionConflict}
			<p>{m.app_profile_session_conflict()}</p>
		{:else}
			<p>{interrupted ? m.app_profile_conversion_retry() : m.app_profile_recovery_desc()}</p>
		{/if}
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
			{#if backup.personas}
				<LegacySelector names={backup.personas.map(p => p.name)} bind:value={selections[backup.id]} />
			{/if}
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
