<script lang="ts">
	import Dexie from 'dexie';
	import { storageFor } from '$lib/db/storage-inventory';
	import { bundledPortrait, vrmGalleryStore } from '$lib/stores/vrm-gallery.svelte';
	import type { Profile } from './catalog';

	let { profile, active = false, size = 44 }: { profile: Profile; active?: boolean; size?: number } = $props();
	let stored = $state<string | null>(null);
	const preview = $derived(active ? vrmGalleryStore.getActiveModel()?.previewUrl : stored);
	// Dexie opens an existing gallery without creating it. Close it after
	// reading the portrait so it cannot hold up an archive deletion.
	async function portrait(item: Profile) {
		const { name, storeName } = storageFor(item.id).localforage.vrm;
		const gallery = new Dexie(name);
		try {
			await gallery.open();
			const models = gallery.table<string, string>(storeName);
			const id = await models.get('active-model-id') ?? item.avatar ?? 'default-sample-b';
			const data = bundledPortrait(id) ?? await models.get('model-preview-v2-' + id);
			return data?.startsWith('data:image/') || data?.startsWith('/models/') ? data : null;
		} finally { gallery.close(); }
	}
	$effect(() => {
		if (active) return;
		let closed = false;
		stored = null;
		void portrait(profile).then(value => {
			if (!closed) stored = value;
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
