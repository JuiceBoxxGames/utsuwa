import Dexie from 'dexie';
import { DIRECTORY_DB, DIRECTORY_SIGNAL, PROFILE_PREFIX, storageFor } from '../db/storage-inventory';
import { isProfileId, ORIGINAL, parseCatalog, type Catalog, type Profile } from './catalog';

const directory = new Dexie(DIRECTORY_DB);
directory.version(1).stores({ records: '' });
const records = directory.table<Catalog, string>('records');
const readRows = () => records.bulkGet(['active', 'mirror', 'changing']);

// Never use a missing or malformed row to initialize a replacement companion.
// The mirror is committed alongside the primary. A partial update cannot
// expose a destination before its data is ready.
export async function readDirectory(): Promise<Catalog | null> {
	const [current, mirror, changing] = await readRows();
	if (changing !== undefined) throw new Error('Interrupted data change');
	if (current === undefined && mirror === undefined) {
		if (localStorage.getItem(DIRECTORY_SIGNAL) !== null ||
			Object.keys(localStorage).some(key => key.startsWith(PROFILE_PREFIX)) ||
			(indexedDB.databases && (await indexedDB.databases()).some(d => d.name?.startsWith(PROFILE_PREFIX)))) {
			throw new Error('Missing companion directory');
		}
		return null;
	}
	try {
		return parseCatalog(current);
	} catch {
		return parseCatalog(mirror);
	}
}

async function assertCurrent(expectedRevision: number, next: Catalog, finishing = false) {
	parseCatalog(next);
	const [current, mirror, changing] = await readRows();
	let previous: Catalog | null = null;
	if (current !== undefined || mirror !== undefined) {
		try { previous = parseCatalog(current); } catch { previous = parseCatalog(mirror); }
	}
	if ((previous?.revision ?? 0) !== expectedRevision || next.revision !== expectedRevision + 1 ||
		(finishing ? changing?.activation !== next.activation : changing !== undefined)) {
		throw new Error('The companion directory changed in another window');
	}
}

// A reset can span several databases. If interrupted, keep the old binding
// but never let a partially reset profile boot or accept background writes.
export async function beginDataChange(expectedRevision: number, next: Catalog) {
	await directory.transaction('rw', records, async () => {
		await assertCurrent(expectedRevision, next);
		await records.put(next, 'changing');
	});
}

export async function commitDirectory(expectedRevision: number, next: Catalog, finishing = false): Promise<void> {
	await directory.transaction('rw', records, async () => {
		await assertCurrent(expectedRevision, next, finishing);
		await records.bulkPut([next, next], ['active', 'mirror']);
		if (finishing) await records.delete('changing');
	});
	// An out-of-space signal cannot roll back an already committed switch.
	try { localStorage.setItem(DIRECTORY_SIGNAL, String(next.revision)); } catch { /* also broadcast by the coordinator */ }
}

// Dynamic mode opens existing databases without creating or upgrading them.
// This runs before importing any module with startup writes.
export async function inspectProfile(id: string) {
	const names = storageFor(id);
	const db = new Dexie(names.indexedDb);
	try {
		await db.open();
		const character = await db.table('characterStates').toCollection().first();
		if (!character || typeof character.name !== 'string' || !Array.isArray(character.completedEvents) ||
			!character.mood || !character.personality || !character.firstMet) throw new Error('Incomplete companion save');
		for (const name of ['facts', 'conversationTurns', 'sessions', 'reminders', 'completedEvents']) {
			if (!db.tables.some(table => table.name === name)) throw new Error('Missing companion data');
		}
		return character.name as string;
	} finally {
		db.close();
	}
}

export async function validateDestination(catalog: Catalog) {
	const profile = catalog.profiles.find(p => p.id === catalog.active);
	if (!profile || profile.archived) throw new Error('Unavailable companion');
	await inspectProfile(profile.id);
	const names = storageFor(profile.id);
	for (const key of [names.localStorage.settings, names.localStorage.mcp, names.localStorage.display]) {
		const raw = localStorage.getItem(key);
		if (raw !== null) {
			const value = JSON.parse(raw);
			if (!value || typeof value !== 'object' || Array.isArray(value) !== (key === names.localStorage.mcp)) {
				throw new Error('Unreadable profile settings');
			}
		}
	}
}

// If both catalog rows were lost, enumerate names without opening the normal
// Svelte stores. Keep even unreadable profiles discoverable for a later retry.
export async function recoveryOptions(originalName: string) {
	const raw = await readRows();
	let catalog: Catalog | undefined;
	for (const row of raw.slice(0, 2)) {
		try { catalog = parseCatalog(row); break; } catch { /* try the mirror */ }
	}
	const profiles: Profile[] = catalog?.profiles.map(profile => ({ ...profile })) ?? [{ id: ORIGINAL, name: originalName }];
	if (raw[2] !== undefined && catalog) {
		const interrupted = profiles.find(p => p.id === catalog.active);
		if (interrupted) interrupted.archived = true;
	}
	if (!catalog) {
		if (!indexedDB.databases) throw new Error('Cannot safely enumerate the existing profiles');
		for (const database of await indexedDB.databases()) {
			const name = database.name;
			if (!name?.startsWith(PROFILE_PREFIX) || !name.endsWith('.utsuwa-db')) continue;
			const id = name.slice(PROFILE_PREFIX.length, -'.utsuwa-db'.length);
			if (id !== ORIGINAL && isProfileId(id)) profiles.push({ id, name: id });
		}
	}
	const available: Profile[] = [];
	for (const profile of profiles) {
		try {
			const name = await inspectProfile(profile.id);
			if (!catalog) profile.name = name;
			if (!profile.archived && catalog?.active !== profile.id) available.push(profile);
		} catch { /* never remove an unreadable store */ }
	}
	return { profiles, available, revision: catalog?.revision ?? 0, fingerprint: JSON.stringify(raw) };
}

export async function confirmRecovery(
	options: Awaited<ReturnType<typeof recoveryOptions>>,
	profile: Profile
) {
	const profiles = [...options.profiles];
	if (!profiles.some(p => p.id === profile.id)) profiles.push(profile);
	const next = parseCatalog({
		version: 1, active: profile.id, activation: crypto.randomUUID(),
		revision: options.revision + 1, profiles
	});
	await validateDestination(next);
	await directory.transaction('rw', records, async () => {
		const raw = await readRows();
		if (JSON.stringify(raw) !== options.fingerprint) throw new Error('Recovery already in progress');
		if (raw[0]) await records.put(raw[0], 'before-recovery-' + next.activation);
		await records.delete('changing');
		await records.bulkPut([next, next], ['active', 'mirror']);
	});
	try { localStorage.setItem(DIRECTORY_SIGNAL, String(next.revision)); } catch { /* safe to reload */ }
}
