import localforage from 'localforage';
import type { Inventory } from '$lib/db/storage-inventory';
import { isLookId, readWardrobe } from '$lib/stores/wardrobe-data';
import { isQuotaError } from './quota';

export const wardrobeKey = 'wardrobe-v1';
export const previewKey = (id: string) => 'look-preview-' + id;
export const blobKey = (id: string) => 'look-blob-' + id;

function filename(id: string) {
	if (!isLookId(id)) throw new Error('Invalid look ID');
	return id + '.vrm';
}

async function getRoot() {
	if (!navigator.storage?.getDirectory) return;
	try { return await navigator.storage.getDirectory(); }
	catch (error) {
		// Private WebKit contexts can expose getDirectory but reject even
		// the root handle. Keep real read and write errors distinguishable.
		if (unavailable(error) || (error instanceof DOMException && error.name === 'UnknownError')) return;
		throw error;
	}
}

async function directory(names: Inventory, create = false) {
	return (await getRoot())?.getDirectoryHandle(names.lookDirectory, { create });
}

function unavailable(error: unknown) {
	return error instanceof DOMException &&
		['NotFoundError', 'NotAllowedError', 'SecurityError', 'NotSupportedError'].includes(error.name);
}

export async function clearLookFiles(names: Inventory) {
	try {
		const root = await getRoot();
		if (!root && (await lookFiles(names).metadata()).looks.some(look => look.opfs)) {
			throw new Error('Wardrobe file storage unavailable');
		}
		await root?.removeEntry(names.lookDirectory, { recursive: true });
	} catch (error) {
		if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
	}
}

export function lookFiles(names: Inventory) {
	const assets = localforage.createInstance(names.localforage.vrm);

	async function read(id: string): Promise<Blob | null> {
		const path = filename(id);
		const saved = await assets.getItem<Blob>(blobKey(id));
		if (saved instanceof Blob) return saved;
		try {
			const dir = await directory(names);
			if (dir) return await (await dir.getFileHandle(path)).getFile();
		} catch (error) {
			if (!unavailable(error)) throw error;
		}
		return null;
	}

	async function remove(id: string, opfs = false) {
		const path = filename(id);
		try {
			const dir = await directory(names);
			if (!dir && opfs) throw new Error('Wardrobe file storage unavailable');
			await dir?.removeEntry(path);
		} catch (error) {
			const missing = error instanceof DOMException && error.name === 'NotFoundError';
			if (!missing && (opfs || !unavailable(error))) throw error;
		}
		await Promise.all([assets.removeItem(blobKey(id)), assets.removeItem(previewKey(id))]);
	}

	async function save(id: string, file: Blob, preview?: string) {
		const path = filename(id);
		if (await read(id)) throw new Error('Duplicate look ID');
		try {
			let written = false;
			try {
				const dir = await directory(names, true);
				if (dir) {
					const handle = await dir.getFileHandle(path, { create: true });
					const writer = await handle.createWritable();
					try {
						await writer.write(file);
						await writer.close();
						written = true;
					} catch (error) {
						await writer.abort().catch(() => {});
						throw error;
					}
				}
			} catch (error) {
				if (isQuotaError(error)) throw error;
				// Some WebViews expose getDirectory but have no writable handles.
				await remove(id);
			}
			if (!written) await assets.setItem(blobKey(id), file);
			if (preview) await assets.setItem(previewKey(id), preview);
			if ((await read(id))?.size !== file.size) throw new Error('Incomplete look');
			return written;
		} catch (error) {
			await remove(id).catch(() => {});
			throw error;
		}
	}

	return {
		read, save, remove, assets,
		async metadata() { return readWardrobe(await assets.getItem(wardrobeKey)); }
	};
}
