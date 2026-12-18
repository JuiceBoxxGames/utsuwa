import localforage from 'localforage';
import Dexie from 'dexie';
import { legacyCharacter, legacyIndex, legacyOwner, type LegacyPersona } from './legacy';
import { readWardrobe } from '$lib/stores/wardrobe-data';
import { blobKey, lookFiles, previewKey, wardrobeKey } from '$lib/services/storage/looks';
import type { UtsuwaDatabase } from '$lib/db';
import { CONVERTED_DB, listProfileTargets, storageFor, type Inventory } from '$lib/db/storage-inventory';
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
	personas?: LegacyPersona[];
	sessionOwners?: [number, string][];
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

async function readPart(io: BackupIO, id: string, range: Range, index: number) {
	const bytes = await io.read(id, range.first + index, false);
	if (bytes.byteLength !== Math.min(PART_SIZE, range.size - index * PART_SIZE)) {
		throw new Error('Incomplete recovery copy');
	}
	return bytes;
}

async function readRange(io: BackupIO, id: string, range: Range, mime?: string) {
	if (!Number.isSafeInteger(range.first) || range.first < 1 || !Number.isSafeInteger(range.size) ||
		range.size < 0 || range.count !== Math.ceil(range.size / PART_SIZE)) throw new Error('Invalid part range');
	const parts: ArrayBuffer[] = [];
	for (let i = 0; i < range.count; i++) {
		const bytes = await readPart(io, id, range, i);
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
	if (snapshot.legacy && (!snapshot.personas || !snapshot.sessionOwners)) {
		// Older recovery files have no ownership index. Rebuild it from the
		// authenticated records without changing the order of an existing picker.
		const names = storageFor(snapshot.profile.id).localStorage;
		const ownership = legacyIndex();
		let settings = new Map<string, string>();
		for (const entry of snapshot.entries) {
			if (entry.kind === 'table') ownership.collect(entry.table, await readRange(io, id, entry.range) as Row[]);
			if (entry.kind === 'settings') settings = new Map(await readRange(io, id, entry.range) as [string, string][]);
		}
		const inferred = ownership.finish(settings.get(names.legacyPersonaCards) ?? null,
			settings.get(names.legacyPersonaActiveId) ?? null);
		snapshot.personas ??= inferred.personas;
		snapshot.sessionOwners = inferred.sessionOwners;
	}
	return snapshot;
}

type Row = Record<string, unknown>;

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
export async function makeBackup(db: Dexie, profile: Profile, beforeOverwrite = false): Promise<Snapshot> {
	const source = storageFor(profile.id, '', db.name === CONVERTED_DB);
	await db.open();
	const legacy = db.verno === 1;
	if (db.name !== source.indexedDb || (!legacy && await db.table('characterStates').count() !== 1)) {
		throw new Error('Missing source profile');
	}
	const id = crypto.randomUUID();
	const io = await backupIO();
	const entries: Entry[] = [];
	const ownership = legacy ? legacyIndex() : undefined;
	let next = 1;
	let total = 0;
	let published = false;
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
			const expected = await table.count();
			let copied = 0;
			let lastId: number | undefined;
			for (;;) {
				const page = lastId === undefined ? table.orderBy(':id') : table.where(':id').above(lastId);
				const rows = await page.limit(256).toArray();
				if (!rows.length) break;
				copied += rows.length;
				if (copied > expected) throw new Error('Unexpected rows during backup');
				ownership?.collect(table.name, rows);
				entries.push({ kind: 'table', table: table.name, range: await write(rows) });
				lastId = rows[rows.length - 1].id;
				if (rows.length < 256) break;
			}
			// Verifying each chunk proves its contents, but cannot detect a
			// missing page. Compare against the source before publishing.
			if (copied !== expected || copied !== await table.count()) throw new Error('Incomplete table backup');
		}
		const files = lookFiles(source);
		const rawWardrobe = await files.assets.getItem(wardrobeKey);
		const wardrobe = readWardrobe(rawWardrobe);
		const removed = new Set(wardrobe.looks.filter(look => look.deleting)
			.flatMap(look => [blobKey(look.id), previewKey(look.id)]));
		// Recovery always restores the model into IndexedDB. Never recreate a
		// look the user already deleted, even if file cleanup is still pending.
		wardrobe.looks = wardrobe.looks.filter(look => !look.deleting).map(look => ({ ...look, opfs: false }));
		for (const store of Object.keys(source.localforage) as AssetStore[]) {
			const assets = localforage.createInstance(source.localforage[store]);
			const keys = await assets.keys();
			if (keys.length !== await assets.length() || new Set(keys).size !== keys.length) throw new Error('Incomplete file list');
			if (store === 'vrm' && keys.includes(wardrobeKey) !== (rawWardrobe !== null)) {
				throw new Error('Missing wardrobe index');
			}
			for (const key of keys) {
				if (store === 'vrm' && removed.has(key)) continue;
				const value = store === 'vrm' && key === wardrobeKey ? wardrobe : await assets.getItem(key);
				if (value === null) throw new Error('Asset disappeared during backup');
				const mime = value instanceof Blob ? value.type : undefined;
				entries.push({ kind: 'asset', store, key, mime, range: await write(value) });
			}
			if (keys.length !== await assets.length()) throw new Error('Files changed during backup');
		}
		// File-system looks restore to the same fallback the app uses on
		// devices without writable OPFS handles.
		const backedUp = new Set(entries.flatMap(e => e.kind === 'asset' && e.store === 'vrm' ? [e.key] : []));
		for (const look of wardrobe.looks) {
			const key = blobKey(look.id);
			if (backedUp.has(key)) continue;
			const file = await files.read(look.id);
			if (!file) throw new Error('Missing wardrobe file');
			entries.push({ kind: 'asset', store: 'vrm', key, mime: file.type, range: await write(file) });
		}
		const settings = listProfileTargets(source, Object.keys(localStorage)).localStorage.map(key => {
			const value = localStorage.getItem(key);
			if (value === null) throw new Error('Missing setting during backup');
			return [key, value] as const;
		});
		entries.push({ kind: 'settings', range: await write(settings) });
		const snapshot: Snapshot = { id, version: 1, legacy: legacy || undefined, createdAt: Date.now(), profile, entries, bytes: total };
		if (ownership) {
			const saved = new Map(settings);
			Object.assign(snapshot, ownership.finish(
				saved.get(source.localStorage.legacyPersonaCards) ?? null,
				saved.get(source.localStorage.legacyPersonaActiveId) ?? null
			));
		}
		// A large photo library can push the manifest itself over the IPC
		// limit. Keep the single-part format for smaller recovery copies.
		const encoded = encodeRecord(snapshot);
		await writePart(0, encoded.length <= PART_SIZE ? encoded :
			encodeRecord({ index: await write(new Blob([encoded])) }));
		await io.finish(id);
		published = true;
		const saved = await manifest(io, id);
		if (beforeOverwrite) {
			// Reopen the published copy through the same authenticated reads
			// used for recovery before clearing anything from the source.
			for (const { range } of saved.entries) {
				for (let i = 0; i < range.count; i++) await readPart(io, id, range, i);
			}
		}
		return saved;
	} catch (error) {
		await io.remove(id, !published).catch(() => {});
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
export async function restoreBackup(id: string, db: UtsuwaDatabase, destination: string, member = 0) {
	const to = storageFor(destination);
	if (destination === ORIGINAL || db.name !== to.indexedDb || await Dexie.exists(db.name)) {
		throw new Error('Restore needs an unused profile');
	}
	const io = await backupIO();
	const snapshot = await manifest(io, id);
	await restoreEntries(db, io, snapshot, to, member);
}

// Only the initial version 1 conversion may resume unfinished table writes.
// The old files and connections already belong to the original binding.
export async function convertLegacy(id: string, profiles: Profile[]) {
	const io = await backupIO();
	const snapshot = await manifest(io, id);
	if (!snapshot.legacy || snapshot.profile.id !== ORIGINAL || profiles[0]?.id !== ORIGINAL ||
		profiles.length !== snapshot.personas?.length) throw new Error('Invalid conversion');
	const { UtsuwaDatabase } = await import('../db/database');
	for (const [index, profile] of profiles.entries()) {
		const to = storageFor(profile.id, '', true);
		const db = new UtsuwaDatabase(to);
		try { await restoreEntries(db, io, snapshot, to, index, true); }
		finally { db.close(); }
	}
}

async function restoreEntries(db: Dexie, io: BackupIO, snapshot: Snapshot, to: Inventory, member: number, converting = false) {
	const { id } = snapshot;
	const from = storageFor(snapshot.profile.id);
	const persona = snapshot.personas?.[member];
	const links = new Map(snapshot.sessionOwners);
	if (snapshot.legacy && !persona) throw new Error('Unknown legacy persona');
	let character: Row | undefined;
	const counts = new Map<string, number>();
	async function insert(name: string, rows: Row[]) {
		if (!rows.length) return;
		const table = db.table(name);
		const keys = rows.map(row => {
			if (typeof row.id !== 'number' || !Number.isSafeInteger(row.id)) throw new Error('Missing record ID');
			return row.id;
		});
		await db.transaction('rw', table, async () => {
			// A crash may have left fully committed pages. Compare each one
			// before continuing and never replace a different record.
			if (!converting || (await table.bulkGet(keys)).every(row => row === undefined)) await table.bulkAdd(rows);
			verify(encodeRecord(rows), encodeRecord(await table.bulkGet(keys)));
		});
		counts.set(name, (counts.get(name) ?? 0) + rows.length);
	}

	for (const entry of snapshot.entries) {
		if (entry.kind === 'table') {
			const rows = await readRange(io, id, entry.range) as Row[];
			if (!persona) await insert(entry.table, rows);
			else {
				// Obsolete companion records remain in the old DB and encrypted copy.
				if (entry.table === 'companion') continue;
				const owned = rows.filter(row => legacyOwner(entry.table, row, links) === persona.id);
				if (entry.table === 'characterStates') {
					if (owned.length > 1 || (owned.length && character)) throw new Error('Duplicate legacy persona');
					character ??= owned[0];
				} else await insert(entry.table, owned.map(({ personaId: _id, ...row }) => row));
			}
		} else if (converting || (persona && member !== 0)) {
			// Legacy files, secrets and tool permissions were global. Never
			// duplicate them into a different persona.
			continue;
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
				if (persona && (source === from.localStorage.legacyPersonaCards || source === from.localStorage.legacyPersonaActiveId)) continue;
				const key = translateKey(source, from, to);
				if (typeof raw !== 'string') throw new Error('Missing setting');
				localStorage.setItem(key, raw);
				if (localStorage.getItem(key) !== raw) throw new Error('Unverified setting');
			}
		} else throw new Error('Unrecognized recovery record');
	}
	if (persona) await insert('characterStates', [legacyCharacter(persona, character, snapshot.createdAt)]);
	for (const table of db.tables) {
		if (await table.count() !== (counts.get(table.name) ?? 0)) throw new Error('Unexpected rows in restored database');
	}
}
