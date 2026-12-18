import Dexie from 'dexie';
import { CURRENT_SCHEMA } from '../db/schema';
import { DIRECTORY_DB, DIRECTORY_SIGNAL, PROFILE_PREFIX, storageFor } from '../db/storage-inventory';
import { availableName, confirmedCatalog, isProfileId, ORIGINAL, parseCatalog, type Catalog, type Profile } from './catalog';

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
	return confirmedCatalog(current, mirror);
}

async function assertCurrent(expectedRevision: number, next: Catalog, finishing = false) {
	parseCatalog(next);
	const [current, mirror, changing] = await readRows();
	let previous: Catalog | null = null;
	if (current !== undefined || mirror !== undefined) {
		previous = confirmedCatalog(current, mirror);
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
export async function inspectProfile(id: string, initial = false) {
	const names = storageFor(id);
	const db = new Dexie(names.indexedDb);
	try {
		await db.open();
		if (!Number.isInteger(db.verno) || db.verno < 1 || db.verno > CURRENT_SCHEMA ||
			(!initial && db.verno !== CURRENT_SCHEMA)) throw new Error('Unsupported companion schema');
		for (const name of ['facts', 'conversationTurns', 'sessions', 'completedEvents',
			...(db.verno >= 4 ? ['reminders'] : []), ...(db.verno === 1 ? ['companion'] : [])]) {
			if (!db.tables.some(table => table.name === name)) throw new Error('Missing companion data');
		}
		if (initial && db.verno === 1) {
			// The old v1 -> v2 migration removes extra personas. Snapshot
			// the untouched layout before allowing that upgrade to run.
			const { makeBackup } = await import('./backup');
			const { m } = await import('$lib/paraglide/messages');
			await makeBackup(db, { id, name: m.app_profile_original() });
			db.close();
			const { UtsuwaDatabase } = await import('../db/database');
			const upgraded = new UtsuwaDatabase(names);
			try { await upgraded.open(); } finally { upgraded.close(); }
			return '';
		}
		const rows = await db.table('characterStates').limit(2).toArray();
		if (!rows.length && initial) return '';
		if (rows.length !== 1) throw new Error('Missing or ambiguous companion save');
		const [character] = rows;
		if (!character || typeof character.name !== 'string' || !Array.isArray(character.completedEvents) ||
			!record(character.mood) || !record(character.personality) ||
			!character.firstMet || !Number.isFinite(new Date(character.firstMet).getTime())) throw new Error('Incomplete companion save');
		return character.name as string;
	} finally {
		db.close();
	}
}

const record = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === 'object' && !Array.isArray(value);

function validateSettings(id: string) {
	const { localStorage: keys, localStorageModulePrefix } = storageFor(id);
	const modules = Object.keys(localStorage).filter(key => key.startsWith(localStorageModulePrefix));
	for (const key of [keys.settings, keys.mcp, keys.display, ...modules]) {
		const raw = localStorage.getItem(key);
		if (raw === null) continue;
		const value = JSON.parse(raw);
		if (key === keys.mcp) {
			if (Array.isArray(value) && value.every(record)) continue;
		} else if (record(value)) {
			if (key === keys.settings) {
				if ((value.providerConfigs === undefined || (record(value.providerConfigs) &&
						Object.values(value.providerConfigs).every(record))) &&
					(value.addedProviders === undefined || record(value.addedProviders))) continue;
			} else if (!key.startsWith(localStorageModulePrefix) ||
				value.settings === undefined || record(value.settings)) continue;
		}
		throw new Error('Unreadable profile settings');
	}
}

export async function inspectOriginal() {
	validateSettings(ORIGINAL);
	const name = storageFor(ORIGINAL).indexedDb;
	if (!await Dexie.exists(name)) return;
	const inspect = () => inspectProfile(ORIGINAL, true);
	// The main window and overlay can start on the same frame.
	if (navigator.locks) await navigator.locks.request(DIRECTORY_DB + '.upgrade', inspect);
	else await inspect();
}

export async function validateDestination(catalog: Catalog) {
	const profile = catalog.profiles.find(p => p.id === catalog.active);
	if (!profile || profile.archived) throw new Error('Unavailable companion');
	await inspectProfile(profile.id);
	validateSettings(profile.id);
}

// Keep unreadable stores discoverable. When the two valid copies disagree,
// preserve both lists and ask which healthy save to open.
export async function recoveryOptions(originalName: string) {
	const raw = await readRows();
	const copies: Catalog[] = [];
	for (const row of raw.slice(0, 2)) {
		try { copies.push(parseCatalog(row)); } catch { /* inspect both copies */ }
	}
	const profiles: Profile[] = [];
	for (const copy of copies) {
		for (const entry of copy.profiles) {
			const previous = profiles.find(p => p.id === entry.id);
			if (!previous) profiles.push({ ...entry });
			else if (entry.blocked) Object.assign(previous, entry);
		}
	}
	if (!copies.length) {
		profiles.push({ id: ORIGINAL, name: originalName });
		if (!indexedDB.databases) throw new Error('Cannot safely enumerate the existing profiles');
		for (const database of await indexedDB.databases()) {
			const name = database.name;
			if (!name?.startsWith(PROFILE_PREFIX) || !name.endsWith('.utsuwa-db')) continue;
			const id = name.slice(PROFILE_PREFIX.length, -'.utsuwa-db'.length);
			if (id !== ORIGINAL && isProfileId(id)) profiles.push({ id, name: id });
		}
	}
	if (raw[2] !== undefined) {
		const affected = new Set([...copies.map(copy => copy.active), raw[2]?.active]);
		for (const profile of profiles) {
			if (affected.has(profile.id) || (!copies.length && !isProfileId(raw[2]?.active))) {
				profile.archived = true;
				profile.blocked = 'interrupted';
			}
		}
	}
	const available: Profile[] = [];
	for (const profile of profiles) {
		if (profile.archived) continue;
		try {
			const name = await inspectProfile(profile.id);
			if (!copies.length) profile.name = availableName(name, profiles.filter(p => p.id !== profile.id));
			validateSettings(profile.id);
			available.push(profile);
		} catch { /* never remove an unreadable store */ }
	}
	const revision = Math.max(0, ...copies.map(c => c.revision));
	return { profiles, available, revision, fingerprint: JSON.stringify(raw) };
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
		for (const [index, row] of raw.entries()) {
			if (row !== undefined) await records.put(row, 'before-recovery-' + next.activation + '-' + index);
		}
		await records.delete('changing');
		await records.bulkPut([next, next], ['active', 'mirror']);
	});
	try { localStorage.setItem(DIRECTORY_SIGNAL, String(next.revision)); } catch { /* safe to reload */ }
}
