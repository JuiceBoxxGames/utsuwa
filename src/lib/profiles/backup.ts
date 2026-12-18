import localforage from 'localforage';
import Dexie from 'dexie';
import { LEGACY_STORES } from '$lib/db/schema';
import { blobKey, lookFiles } from '$lib/services/storage/looks';
import type { UtsuwaDatabase } from '$lib/db';
import { listProfileTargets, storageFor, type Inventory } from '$lib/db/storage-inventory';
import { backupIO, type BackupIO } from './backup-io';
import { encodeRecord, decodeRecord } from './codec';
import { isProfileId, ORIGINAL, type Profile } from './catalog';

const PART_SIZE = 1024 * 1024;
type AssetStore = keyof Inventory['localforage'];
interface Range { first: number; count: number; size: number }
type Entry =
	| { kind: 'table'; table: string; range: Range }
	| { kind: 'asset'; store: AssetStore; key: string; mime?: string; range: Range }
	| { kind: 'settings'; range: Range };

export interface Snapshot {
	id: string;
	version: 1;
	legacy?: true;
	createdAt: number;
	profile: Profile;
	entries: Entry[];
	bytes: number;
}

function verify(expected: Uint8Array, actual: Uint8Array) {
	if (actual.length !== expected.length || !actual.every((b, i) => expected[i] === b)) {
		throw new Error('Recovery copy verification failed');
	}
}

async function readRange(io: BackupIO, id: string, range: Range, mime?: string) {
	if (!Number.isSafeInteger(range.first) || range.first < 1 || !Number.isSafeInteger(range.size) ||
		range.size < 0 || range.count !== Math.ceil(range.size / PART_SIZE)) throw new Error('Invalid part range');
	const parts: ArrayBuffer[] = [];
	for (let i = 0; i < range.count; i++) {
		const bytes = await io.read(id, range.first + i, false);
		if (bytes.byteLength !== Math.min(PART_SIZE, range.size - i * PART_SIZE)) {
			throw new Error('Incomplete recovery copy');
		}
		parts.push(bytes.slice().buffer);
	}
	const result = new Blob(parts, { type: mime });
	return mime === undefined ? decodeRecord(new Uint8Array(await result.arrayBuffer())) : result;
}

async function manifest(io: BackupIO, id: string): Promise<Snapshot> {
	const header = decodeRecord(await io.read(id, 0, false)) as Snapshot | { index: Range };
	const snapshot = 'index' in header ? await readRange(io, id, header.index) as Snapshot : header;
	if (snapshot?.version !== 1 || snapshot.id !== id || !isProfileId(snapshot.profile?.id) ||
		!Array.isArray(snapshot.entries) || !snapshot.entries.some(e => e.kind === 'settings') ||
		(!snapshot.legacy && !snapshot.entries.some(e => e.kind === 'table' && e.table === 'characterStates'))) {
		throw new Error('Invalid recovery copy');
	}
	return snapshot;
}

export async function listBackups() {
	const io = await backupIO();
	const results = await Promise.allSettled((await io.list()).map(id => manifest(io, id)));
	const backups = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
	return { backups: backups.sort((a, b) => b.createdAt - a.createdAt), unreadable: backups.length !== results.length };
}

export async function removeBackup(id: string) {
	await (await backupIO()).remove(id, false);
}

// Call only after both windows have flushed and paused. Photos and VRMs are
// transferred one chunk at a time. The manifest is the last part published.
export async function makeBackup(db: Dexie, profile: Profile): Promise<Snapshot> {
	const source = storageFor(profile.id);
	await db.open();
	const legacy = db.verno === 1;
	if (db.name !== source.indexedDb || (!legacy && await db.table('characterStates').count() !== 1)) {
		throw new Error('Missing source profile');
	}
	const id = crypto.randomUUID();
	const io = await backupIO();
	const entries: Entry[] = [];
	let next = 1;
	let total = 0;
	async function writePart(index: number, bytes: Uint8Array) {
		await io.write(id, index, bytes);
		verify(bytes, await io.read(id, index, true));
		total += bytes.byteLength;
	}
	async function write(value: unknown): Promise<Range> {
		const file = value instanceof Blob ? value : new Blob([encodeRecord(value)]);
		const first = next;
		for (let offset = 0; offset < file.size; offset += PART_SIZE) {
			const bytes = new Uint8Array(await file.slice(offset, offset + PART_SIZE).arrayBuffer());
			await writePart(next++, bytes);
		}
		return { first, count: next - first, size: file.size };
	}
	try {
		for (const table of db.tables) {
			let lastId: number | undefined;
			for (;;) {
				const page = lastId === undefined ? table.orderBy(':id') : table.where(':id').above(lastId);
				const rows = await page.limit(256).toArray();
				if (!rows.length) break;
				entries.push({ kind: 'table', table: table.name, range: await write(rows) });
				lastId = rows[rows.length - 1].id;
				if (rows.length < 256) break;
			}
		}
		for (const store of Object.keys(source.localforage) as AssetStore[]) {
			const assets = localforage.createInstance(source.localforage[store]);
			for (const key of await assets.keys()) {
				const value = await assets.getItem(key);
				if (value === null) throw new Error('Asset disappeared during backup');
				const mime = value instanceof Blob ? value.type : undefined;
				entries.push({ kind: 'asset', store, key, mime, range: await write(value) });
			}
		}
		// File-system looks restore to the same fallback the app uses on
		// devices without writable OPFS handles.
		const files = lookFiles(source);
		const backedUp = new Set(entries.flatMap(e => e.kind === 'asset' && e.store === 'vrm' ? [e.key] : []));
		for (const look of (await files.metadata()).looks) {
			const key = blobKey(look.id);
			if (backedUp.has(key)) continue;
			const file = await files.read(look.id);
			if (!file) throw new Error('Missing wardrobe file');
			entries.push({ kind: 'asset', store: 'vrm', key, mime: file.type, range: await write(file) });
		}
		const settings = listProfileTargets(source, Object.keys(localStorage)).localStorage
			.map(key => [key, localStorage.getItem(key)]);
		entries.push({ kind: 'settings', range: await write(settings) });
		const snapshot: Snapshot = { id, version: 1, legacy: legacy || undefined, createdAt: Date.now(), profile, entries, bytes: total };
		// A large photo library can push the manifest itself over the IPC
		// limit. Keep the single-part format for smaller recovery copies.
		const encoded = encodeRecord(snapshot);
		await writePart(0, encoded.length <= PART_SIZE ? encoded :
			encodeRecord({ index: await write(new Blob([encoded])) }));
		await io.finish(id);
		return await manifest(io, id);
	} catch (error) {
		await io.remove(id, true).catch(() => {});
		throw error;
	}
}

function translateKey(key: string, from: Inventory, to: Inventory): string {
	if (!listProfileTargets(from, [key]).localStorage.length) throw new Error('Unowned setting');
	if (key.startsWith(from.localStorageModulePrefix)) {
		return to.localStorageModulePrefix + key.slice(from.localStorageModulePrefix.length);
	}
	const name = (Object.keys(from.localStorage) as (keyof Inventory['localStorage'])[])
		.find(name => from.localStorage[name] === key);
	if (!name) throw new Error('Unrecognized setting');
	return to.localStorage[name];
}

// A restore always goes to a freshly allocated profile. Read it back before
// the coordinator can expose it in the directory or make it active.
export async function restoreBackup(id: string, db: UtsuwaDatabase, destination: string) {
	const to = storageFor(destination);
	if (destination === ORIGINAL || db.name !== to.indexedDb || await Dexie.exists(db.name)) {
		throw new Error('Restore needs an unused profile');
	}
	const io = await backupIO();
	const snapshot = await manifest(io, id);
	if (snapshot.legacy) {
		const legacy = new Dexie(db.name);
		legacy.version(1).stores(LEGACY_STORES);
		try {
			await restoreEntries(legacy, io, snapshot, to);
		} finally {
			legacy.close();
		}
		// Upgrade only the fresh copy. The encrypted file retains every
		// pre-migration persona, including those the old app did not select.
		await db.open();
	} else await restoreEntries(db, io, snapshot, to);
}

async function restoreEntries(db: Dexie, io: BackupIO, snapshot: Snapshot, to: Inventory) {
	const { id } = snapshot;
	const from = storageFor(snapshot.profile.id);
	for (const entry of snapshot.entries) {
		if (entry.kind === 'table') {
			const rows = await readRange(io, id, entry.range) as { id: number }[];
			const table = db.table(entry.table);
			await table.bulkAdd(rows);
			const restored = await table.bulkGet(rows.map(row => row.id));
			verify(encodeRecord(rows), encodeRecord(restored));
		} else if (entry.kind === 'asset') {
			if (!Object.hasOwn(to.localforage, entry.store)) throw new Error('Unknown file store');
			const assets = localforage.createInstance(to.localforage[entry.store]);
			const value = await readRange(io, id, entry.range, entry.mime);
			await assets.setItem(entry.key, value);
			const restored = await assets.getItem(entry.key);
			if (value instanceof Blob) {
				if (!(restored instanceof Blob) || restored.size !== value.size || restored.type !== value.type) {
					throw new Error('Unverified file');
				}
				for (let i = 0; i < value.size; i += PART_SIZE) {
					verify(new Uint8Array(await value.slice(i, i + PART_SIZE).arrayBuffer()),
						new Uint8Array(await restored.slice(i, i + PART_SIZE).arrayBuffer()));
				}
			} else verify(encodeRecord(value), encodeRecord(restored));
		} else if (entry.kind === 'settings') {
			const settings = await readRange(io, id, entry.range) as [string, string][];
			for (const [source, raw] of settings) {
				const key = translateKey(source, from, to);
				if (typeof raw !== 'string') throw new Error('Missing setting');
				localStorage.setItem(key, raw);
				if (localStorage.getItem(key) !== raw) throw new Error('Unverified setting');
			}
		} else throw new Error('Unrecognized recovery record');
	}
}
