import { browser } from '$app/environment';
import { STORAGE_INVENTORY } from '$lib/db/storage-inventory';
import localforage from 'localforage';
import { profilesEnabled, profileSession, withProfileWrite } from '$lib/profiles/runtime';
import { m } from '$lib/paraglide/messages';
import { createTempVrmStoreIntegration } from '$lib/utils/temp-vrm-store';
import { isQuotaError, STORAGE_FULL_MESSAGE } from '$lib/services/storage/quota';

export interface VrmModel {
	id: string;
	name: string;
	url: string;
	previewUrl?: string;
	isDefault: boolean;
	createdAt: number;
}

// Default models bundled with the app (first one is loaded by default).
// See static/models/README.md for each model's license.
const DEFAULT_MODELS: VrmModel[] = [
	{
		id: 'default-sample-b',
		name: 'Tsuki',
		url: '/models/AvatarSample_B.vrm',
		previewUrl: '/models/AvatarSample_B.webp',
		isDefault: true,
		createdAt: 0
	},
	{
		id: 'default-vita',
		name: 'Yuki',
		url: '/models/Vita.vrm',
		previewUrl: '/models/Vita.webp',
		isDefault: true,
		createdAt: 0
	},
	{
		id: 'default-victoria',
		name: 'Momo',
		url: '/models/Victoria_Rubin.vrm',
		previewUrl: '/models/Victoria_Rubin.webp',
		isDefault: true,
		createdAt: 0
	}
];

export function bundledPortrait(id: string) {
	return DEFAULT_MODELS.find(model => model.id === id)?.previewUrl;
}

// Bumped when thumbnail generation changes so stale previews regenerate
const PREVIEW_KEY_PREFIX = 'model-preview-v2-';

// Configure localforage for VRM storage
const vrmStorage = browser
	? localforage.createInstance({ ...STORAGE_INVENTORY.localforage.vrm })
	: null;

function createVrmGalleryStore() {
	// The url to render - null until initFromStorage determines the correct model
	let modelUrl = $state<string | null>(null);
	let models = $state<VrmModel[]>([...DEFAULT_MODELS]);
	let activeModelId = $state<string | null>(DEFAULT_MODELS[0].id);

	// ── Temporary model (for Developer Tools preview) ──
	// Kept in memory only; never persisted to storage.
	const tempVrm = createTempVrmStoreIntegration();
	let tempModelActive = $state(false);
	let tempModelLoading = $state(false);
	let tempModelLoadError = $state(false);

	// Reactive bridge between the integration helper and the store's $state.
	const tempState = {
		get modelUrl() {
			return modelUrl;
		},
		set modelUrl(value: string | null) {
			modelUrl = value;
		},
		get activeModelId() {
			return activeModelId;
		},
		set activeModelId(value: string | null) {
			activeModelId = value;
		},
		// The runtime store clears its own expression list when a preview starts
		get availableExpressions(): string[] {
			return [];
		},
		set availableExpressions(_value: string[]) {},
		get tempModelActive() {
			return tempModelActive;
		},
		set tempModelActive(value: boolean) {
			tempModelActive = value;
		},
		get tempModelLoading() {
			return tempModelLoading;
		},
		set tempModelLoading(value: boolean) {
			tempModelLoading = value;
		},
		get tempModelLoadError() {
			return tempModelLoadError;
		},
		set tempModelLoadError(value: boolean) {
			tempModelLoadError = value;
		}
	};

	let storageError = $state(false);
	let readyResolve: () => void;
	const ready = new Promise<void>(resolve => { readyResolve = resolve; });
	const changes = profilesEnabled && typeof BroadcastChannel !== 'undefined'
		? new BroadcastChannel(STORAGE_INVENTORY.broadcast.avatar) : null;
	const onBaseChange = new Set<() => void>();

	function select(model: VrmModel) {
		if (activeModelId !== model.id) {
			for (const reset of onBaseChange) reset();
		}
		activeModelId = model.id;
		modelUrl = model.url;
	}

	if (browser) {
		void initFromStorage().finally(() => readyResolve());
		if (changes) {
			let sync = ready;
			changes.onmessage = () => {
				sync = sync.then(async () => {
					if (tempModelActive || profileSession.paused) return;
					const saved = await vrmStorage?.getItem<string>('active-model-id');
					const model = models.find(model => model.id === saved);
					if (model) select(model);
					else await initFromStorage();
				}).catch(() => { storageError = true; });
			};
			import.meta.hot?.dispose(() => changes.close());
		}
	}

	async function initFromStorage() {
		const previousUrls = models.map((m) => m.url);
		try {
			// Load saved models list
			const savedModels = await vrmStorage?.getItem<VrmModel[]>('model-list');
			if (savedModels && savedModels.length > 0) {
				const customModels = savedModels.filter((m) => !m.isDefault);

				// Load all blobs concurrently; users with several custom models were
				// paying one storage round-trip per model at boot
				const blobs = await Promise.all(
					customModels.map((model) => vrmStorage?.getItem<Blob>(`model-blob-${model.id}`))
				);
				const restored: VrmModel[] = [];
				customModels.forEach((model, i) => {
					const blob = blobs[i];
					// Regenerate blob URL from stored blob data
					if (blob) {
						restored.push({
							...model,
							url: URL.createObjectURL(blob)
						});
					}
					else storageError = true;
				});

				models = [...DEFAULT_MODELS, ...restored];
			}

			// Restore preview thumbnails for all models (also concurrent)
			const previews = await Promise.all(
				models.map(model => model.isDefault ? null : vrmStorage?.getItem<string>(PREVIEW_KEY_PREFIX + model.id))
			);
			models = models.map((model, i) =>
				previews[i] ? { ...model, previewUrl: previews[i] } : model
			);

			// Load active model ID
			const savedActiveId = await vrmStorage?.getItem<string>('active-model-id');
			const activeModel = models.find(model => model.id === savedActiveId);
			// Retain the original ID and list if a file is temporarily unavailable.
			if (savedActiveId && !activeModel) storageError = true;
			select(activeModel ?? DEFAULT_MODELS[0]);

			// A re-init (syncActiveModel) rebuilt every blob URL; free the old ones
			// now that modelUrl points at the new list
			for (const url of previousUrls) {
				if (url.startsWith('blob:') && !models.some((m) => m.url === url)) URL.revokeObjectURL(url);
			}
		} catch (e) {
			storageError = true;
			if (!modelUrl) select(DEFAULT_MODELS[0]);
		}
	}

	async function saveModels(items: VrmModel[]) {
		if (!vrmStorage || storageError || !tempVrm.canSave(tempState)) throw new Error(m.app_ui_couldnt_add_model());
		const custom = items.filter(model => !model.isDefault).map(({ url, previewUrl, ...rest }) => rest);
		await vrmStorage.setItem('model-list', custom);
	}

	async function setActiveModel(id: string) {
		await ready;
		const model = models.find(m => m.id === id);
		if (!model || !vrmStorage || !tempVrm.canSave(tempState)) return;
		await vrmStorage.setItem('active-model-id', id);
		select(model);
		changes?.postMessage(null);
	}

	async function addModel(file: File, previewDataUrl?: string): Promise<void> {
		await ready;
		if (!vrmStorage || storageError) throw new Error(m.app_ui_couldnt_add_model());
		const { inspectVrm } = await import('$lib/utils/vrm-import');
		const { preview } = await inspectVrm(file);
		const id = 'custom-' + crypto.randomUUID();
		const blob = file.slice(0, file.size, 'model/vrm');
		const item = {
			id, name: file.name.replace(/\.vrm$/i, ''), url: URL.createObjectURL(blob),
			previewUrl: previewDataUrl || preview, isDefault: false, createdAt: Date.now()
		};
		try {
			await vrmStorage.setItem(`model-blob-${id}`, blob);
			if (item.previewUrl) await vrmStorage.setItem(PREVIEW_KEY_PREFIX + id, item.previewUrl);
			await saveModels([...models, item]);
			models = [...models, item];
		} catch (error) {
			URL.revokeObjectURL(item.url);
			await Promise.allSettled([vrmStorage.removeItem('model-blob-' + id), vrmStorage.removeItem(PREVIEW_KEY_PREFIX + id)]);
			throw isQuotaError(error) ? new Error(STORAGE_FULL_MESSAGE, { cause: error }) : error;
		}
	}

	async function removeModel(id: string): Promise<void> {
		const model = models.find(m => m.id === id);
		if (!model || model.isDefault || !vrmStorage) return;
		const before = models;
		models = models.filter(m => m.id !== id);
		try {
			if (activeModelId === id) await setActiveModel(DEFAULT_MODELS[0].id);
			await saveModels(models);
		} catch (error) {
			models = before;
			throw error;
		}
		URL.revokeObjectURL(model.url);
		await vrmStorage.removeItem('model-blob-' + id);
		await vrmStorage.removeItem(PREVIEW_KEY_PREFIX + id);
	}

	function getActiveModel(): VrmModel | null {
		return models.find((m) => m.id === activeModelId) || null;
	}

	async function setModelPreview(modelId: string | null, previewDataUrl: string): Promise<void> {
		if (!modelId || profileSession.paused || storageError) return;

		// Update in models array
		const modelIndex = models.findIndex((m) => m.id === modelId);
		// A render can finish after the user removed this model.
		if (modelIndex === -1) return;
		models[modelIndex] = { ...models[modelIndex], previewUrl: previewDataUrl };
		models = [...models];

		// Save to storage for all models (including defaults) so thumbnails persist
		try { await vrmStorage?.setItem(PREVIEW_KEY_PREFIX + modelId, previewDataUrl); }
		catch { /* The preview can be regenerated without changing the model. */ }
	}

	return {
		get modelUrl() {
			return modelUrl;
		},
		get models() {
			return models;
		},
		get activeModelId() {
			return activeModelId;
		},
		get tempModelActive() {
			return tempModelActive;
		},
		get tempModelLoading() {
			return tempModelLoading;
		},
		get tempModelLoadError() {
			return tempModelLoadError;
		},
		get storageError() { return storageError; },
		onBaseChange(listener: () => void) {
			onBaseChange.add(listener);
			return () => onBaseChange.delete(listener);
		},
		setActiveModel: (id: string) => withProfileWrite(() => setActiveModel(id)),
		addModel: (file: File, preview?: string) => withProfileWrite(() => addModel(file, preview)),
		removeModel: (id: string) => withProfileWrite(() => removeModel(id)),
		getActiveModel,
		setModelPreview,
		// Use vrmStore.loadTempModel / restoreOriginalModel; they also reset runtime state
		loadTempModel: (file: File) => tempVrm.load(tempState, file),
		restoreOriginalModel: () => tempVrm.restore(tempState, models, DEFAULT_MODELS),
		// The runtime store reports load outcomes so a temp preview can settle
		onLoadingFinished: () => tempVrm.onLoadingFinished(tempState),
		onLoadError: () => tempVrm.onError(tempState),
		whenReady: () => ready
	};
}

export const vrmGalleryStore = createVrmGalleryStore();
