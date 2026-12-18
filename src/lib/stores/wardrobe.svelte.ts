import { browser } from '$app/environment';
import { STORAGE_INVENTORY } from '$lib/db/storage-inventory';
import { m } from '$lib/paraglide/messages';
import { profilesEnabled, profileSession, withProfileWrite } from '$lib/profiles/runtime';
import { lookFiles, previewKey, wardrobeKey } from '$lib/services/storage/looks';
import { chatHintStore } from './chat-hint.svelte';
import { vrmGalleryStore } from './vrm-gallery.svelte';
import { photomodeStore } from './photomode.svelte';
import {
	canChooseLook, promptForLooks, readWardrobe,
	type Look, type LookDetails, type Wardrobe
} from './wardrobe-data';

type DisplayLook = Look & { preview?: string; missing: boolean };
type Selection = { id: string; baseId: string; url: string };
type Signal = { type: 'hello' | 'reload' } |
	{ type: 'wear'; base: string; id: string; remaining: number };

function createWardrobe() {
	const names = STORAGE_INVENTORY;
	const files = lookFiles(names);
	const bus = browser && typeof BroadcastChannel !== 'undefined'
		? new BroadcastChannel(names.broadcast.wardrobe) : null;
	const publish = (message: Signal) => bus?.postMessage(message);
	let saved = $state.raw<DisplayLook[]>([]);
	let cooldown = $state(3);
	let remaining = $state(0);
	let worn = $state.raw<Selection>();
	let unreadable = $state(false);
	let sequence = 0;
	let reading = 0;
	const base = $derived(vrmGalleryStore.activeModelId);
	const group = $derived(saved.filter(look => look.baseId === base));
	const selected = $derived(worn?.baseId === base ? worn : undefined);
	const active = $derived(selected?.id ?? 'base');
	const prompt = $derived(!unreadable && !photomodeStore.active
		? promptForLooks(group.filter(look => !look.missing), active, remaining)
		: undefined);

	function clear() {
		sequence++;
		if (worn) URL.revokeObjectURL(worn.url);
		worn = undefined;
		remaining = 0;
	}

	async function refresh() {
		const ticket = ++reading;
		try {
			const data = await files.metadata();
			const entries = await Promise.all(data.looks.map(async look => {
				if (look.deleting) return { ...look, missing: true };
				const preview = await files.assets.getItem<string>(previewKey(look.id));
				const missing = !(await files.read(look.id))?.size;
				return { ...look, preview: preview?.startsWith('data:image/') ? preview : undefined, missing };
			}));
			if (ticket !== reading) return;
			saved = entries;
			cooldown = data.cooldown;
			remaining = Math.min(remaining, cooldown);
			if (worn && !entries.some(look => look.id === worn?.id && !look.missing)) clear();
			unreadable = false;
		} catch {
			if (ticket === reading) unreadable = true;
		}
	}

	function announce() {
		if (profilesEnabled && base) publish({ type: 'wear', base, id: active, remaining });
	}

	// Only the ID and cooldown travel between windows. Each window reads
	// its own file and owns its blob URL. Selection never goes to disk.
	async function wear(id: string, wait = cooldown, broadcast = true) {
		if (profileSession.paused || !base) return;
		const baseId = base;
		const ticket = ++sequence;
		let next: Selection | undefined;
		if (id !== 'base') {
			if (unreadable || !group.some(look => look.id === id && !look.missing)) return;
			const file = await files.read(id);
			if (ticket !== sequence || base !== baseId || profileSession.paused) return;
			if (!file?.size) {
				await refresh();
				throw new Error(m.app_look_unavailable());
			}
			next = { id, baseId, url: URL.createObjectURL(file) };
		}
		if (worn) URL.revokeObjectURL(worn.url);
		worn = next;
		remaining = wait;
		if (broadcast) announce();
	}

	const ready = browser ? vrmGalleryStore.whenReady().then(refresh) : Promise.resolve();
	if (browser) {
		const unsubscribe = vrmGalleryStore.onBaseChange(clear);
		if (bus) {
			let receiving = ready;
			bus.onmessage = ({ data }: MessageEvent<Signal>) => {
				receiving = receiving.then(async () => {
					if (profileSession.paused) return;
					// Web tabs share consent edits but choose their own outfits.
					if (!profilesEnabled && data.type !== 'reload') return;
					if (data.type === 'hello') {
						if (worn || remaining) announce();
					} else if (data.type === 'reload') await refresh();
					else if (data.type === 'wear' && data.base === base) {
						if (data.id === active) remaining = data.remaining;
						else await wear(data.id, data.remaining, false);
					}
				}).catch(() => chatHintStore.showHint(m.app_look_unavailable()));
			};
			if (profilesEnabled) void ready.then(() => publish({ type: 'hello' }));
		}
		import.meta.hot?.dispose(() => { unsubscribe(); bus?.close(); clear(); });
	}

	async function update(change: (data: Wardrobe) => void) {
		async function write() {
			const data = await files.metadata();
			change(data);
			await files.assets.setItem(wardrobeKey, readWardrobe(data));
		}
		// A second tab editing another look must not overwrite this change.
		if (navigator.locks) await navigator.locks.request(names.lookDirectory, write);
		else await write();
		await refresh();
		publish({ type: 'reload' });
	}

	async function add(file: File, details: LookDetails, baseId: string) {
		const model = vrmGalleryStore.getActiveModel();
		if (!model || model.id !== baseId) throw new Error(m.app_look_unavailable());
		const { inspectVrm } = await import('$lib/utils/vrm-import');
		const { preview, heightWarning } = await inspectVrm(file, model.url);
		const id = 'look-' + crypto.randomUUID();
		const opfs = await files.save(id, file.slice(0, file.size, 'model/vrm'), preview);
		try {
			await update(data => data.looks.push({ ...details, id, baseId, heightWarning, opfs }));
		} catch (error) {
			await files.remove(id).catch(() => {});
			throw error;
		}
		void navigator.storage?.persist?.().catch(() => {});
	}

	async function edit(id: string, details: LookDetails) {
		await update(data => {
			const look = data.looks.find(entry => entry.id === id && entry.baseId === base);
			if (!look || look.deleting) throw new Error(m.app_look_unavailable());
			const { name, description, toneHint, enabled } = details;
			Object.assign(look, { name, description, toneHint, enabled });
		});
	}

	async function remove(id: string) {
		// OPFS and IndexedDB cannot commit together. Revoke consent first
		// and retain a retryable entry until both the VRM and preview are gone.
		let opfs = false;
		await update(data => {
			const look = data.looks.find(entry => entry.id === id && entry.baseId === base);
			if (!look) throw new Error(m.app_look_unavailable());
			opfs = !!look.opfs;
			look.enabled = false;
			look.deleting = true;
		});
		try {
			await files.remove(id, opfs);
			await update(data => {
				data.looks = data.looks.filter(look => look.id !== id || !look.deleting);
			});
		} catch (error) {
			throw new Error(m.app_profile_remove_failed(), { cause: error });
		}
	}

	async function onTurn(id?: string) {
		if (remaining) {
			remaining--;
			announce();
		} else if (canChooseLook(prompt, id)) {
			try { await wear(id); }
			catch { chatHintStore.showHint(m.app_look_unavailable()); }
		}
	}

	function failed(url: string, previous?: string) {
		if (selected?.url !== url) return;
		chatHintStore.showHint(m.app_look_unavailable());
		const id = previous && group.some(look => look.id === previous && !look.missing) ? previous : 'base';
		void wear(id, 0).catch(() => clear());
	}

	return {
		get group() { return group; },
		get active() { return active; },
		get url() { return selected?.url; },
		get prompt() { return prompt; },
		get cooldown() { return cooldown; },
		get remaining() { return remaining; },
		get unreadable() { return unreadable; },
		ready, refresh, wear, failed, onTurn,
		add: (file: File, details: LookDetails, baseId: string) => withProfileWrite(() => add(file, details, baseId)),
		edit: (id: string, details: LookDetails) => withProfileWrite(() => edit(id, details)),
		remove: (id: string) => withProfileWrite(() => remove(id)),
		setCooldown: (value: number) => withProfileWrite(() => update(data => { data.cooldown = value; }))
	};
}

export const wardrobeStore = createWardrobe();
