<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '$lib/paraglide/messages';
	import { profileManager } from './manager.svelte';

	onMount(profileManager.start);
</script>

{#if profileManager.busy}
	<div class="switching" role="status" aria-live="polite">{m.app_profile_wait()}</div>
{/if}

<style>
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
