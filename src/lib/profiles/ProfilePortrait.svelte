<script lang="ts">
	import localforage from 'localforage';
	import { storageFor } from '$lib/db/storage-inventory';
	import { vrmGalleryStore } from '$lib/stores/vrm-gallery.svelte';
	import type { Profile } from './catalog';

	let { profile, active = false, size = 44 }: { profile: Profile; active?: boolean; size?: number } = $props();
	let stored = $state<string | null>(null);
	const preview = $derived(active ? vrmGalleryStore.getActiveModel()?.previewUrl : stored);
	// Only request the selected portrait. Do not open the other companion's
	// character database or load a full model into the picker.
	$effect(() => {
		if (active) return;
		const assets = localforage.createInstance(storageFor(profile.id).localforage.vrm);
		let closed = false;
		stored = null;
		void assets.getItem<string>('active-model-id').then(async id => {
			const data = await assets.getItem<string>('model-preview-v2-' + (id ?? profile.avatar ?? 'default-sample-b'));
			if (!closed && data?.startsWith('data:image/')) stored = data;
		}).catch(() => {});
		return () => { closed = true; };
	});
</script>

<span class="portrait" style:width={size + 'px'} style:height={size + 'px'} aria-hidden="true">
	{#if preview}<img src={preview} alt="" />{:else}{Array.from(profile.name)[0]}{/if}
</span>

<style>
	.portrait { flex: none; display: grid; place-items: center; border-radius: var(--radius-control); background: var(--control-selected); overflow: hidden; font-weight: 500; }
	img { width: 100%; height: 100%; object-fit: cover; }
</style>
