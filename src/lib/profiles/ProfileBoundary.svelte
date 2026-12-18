<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '$lib/paraglide/messages';
	import { profileManager } from './manager.svelte';
	import { pendingSettings } from './pending-settings.svelte';

	function retry() {
		try { pendingSettings.retry(); } catch { /* keep the warning visible */ }
	}

	onMount(profileManager.start);
</script>

{#if profileManager.busy}
	<div class="switching" role="status" aria-live="polite">{m.app_profile_wait()}</div>
{:else if pendingSettings.failed}
	<div class="unsaved" role="alert">
		<span>{m.app_profile_settings_unsaved()}</span>
		<button class="btn btn-secondary btn-sm" onclick={retry}>{m.app_profile_retry()}</button>
	</div>
{/if}

<style>
	.unsaved {
		position: fixed;
		bottom: 16px;
		left: 50%;
		transform: translateX(-50%);
		width: min(460px, calc(100vw - 32px));
		display: flex;
		gap: 12px;
		align-items: center;
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-panel);
		padding: 12px;
		font-size: 13px;
		z-index: 1600;
		background: var(--bg-page);
		color: var(--color-error-text);
		box-shadow: var(--shadow-lg);
	}
	.switching {
		position: fixed;
		inset: 0;
		z-index: 2147483647;
		display: grid;
		place-items: center;
		background: var(--bg-page);
		color: var(--text-primary);
		font-size: 14px;
	}
</style>
