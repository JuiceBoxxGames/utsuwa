import Dexie from 'dexie';
import { m } from '$lib/paraglide/messages';
import { profileState, recordedIds, setProfileState, stagedIds, withCreationLock } from './profile-state';
import { makeBackup, convertLegacy } from './backup';
import { CURRENT_SCHEMA } from '../db/schema';
import { CONVERTED_DB, DIRECTORY_DB, DIRECTORY_SIGNAL, PROFILE_PREFIX, PROFILE_STATE_PREFIX, storageFor } from '../db/storage-inventory';
import { availableName, confirmedCatalog, isProfileId, ORIGINAL, parseCatalog, type Catalog, type Profile } from './catalog';

const directory = new Dexie(DIRECTORY_DB);
directory.version(1).stores({ records: '' });
const records = directory.table<Catalog, string>('records');
type Conversion = { catalog: Catalog; backup: string };
const conversions = directory.table<Conversion, string>('records');
const readRows = () => records.bulkGet(['active', 'mirror', 'changing']);

// Never use a missing or malformed row to initialize a replacement companion.
// The mirror is committed alongside the primary. A partial update cannot
// expose a destination before its data is ready.
export async function readDirectory(): Promise<Catalog | null> {
	const [current, mirror, changing] = await readRows();
	if (changing !== undefined) throw new Error('Interrupted data change');
	if (current === undefined && mirror === undefined) {
		if (await conversions.get('converting')) return null;
		if (localStorage.getItem(DIRECTORY_SIGNAL) !== null ||
			Object.keys(localStorage).some(key => key.startsWith(PROFILE_PREFIX) || key.startsWith(PROFILE_STATE_PREFIX)) ||
			(indexedDB.databases && (await indexedDB.databases()).some(d => d.name === CONVERTED_DB || d.name?.startsWith(PROFILE_PREFIX)))) {
			throw new Error('Missing companion directory');
		}
		return null;
	}
	const catalog = confirmedCatalog(current, mirror);
	const state = profileState(catalog.active);
	if (state !== null && state !== 'ready') throw new Error('Incomplete companion');
	return catalog;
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
		setProfileState(next.active, 'write');
	});
}

export async function commitDirectory(expectedRevision: number, next: Catalog, finishing = false): Promise<void> {
	await directory.transaction('rw', records, async () => {
		await assertCurrent(expectedRevision, next, finishing);
		await records.bulkPut([next, next], ['active', 'mirror']);
		if (finishing) await records.delete('changing');
		setProfileState(next.active, 'ready');
	});
	// An out-of-space signal cannot roll back an already committed switch.
	try { localStorage.setItem(DIRECTORY_SIGNAL, String(next.revision)); } catch { /* also broadcast by the coordinator */ }
}

// Dynamic mode opens existing databases without creating or upgrading them.
// This runs before importing any module with startup writes.
export async function inspectProfile(id: string, initial = false, converted = false) {
	const names = storageFor(id, '', converted);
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
			await convertOriginal(db);
			return null;
		}
		const characters = db.table('characterStates');
		const rows = await characters.limit(2).toArray();
		// A new install can have an empty store. A short read of an existing
		// companion must never take that path, even before the first backup.
		if (!rows.length && initial && await characters.count() === 0) return null;
		if (rows.length !== 1) throw new Error('Missing or ambiguous companion save');
		const [character] = rows;
		if (!character || !Number.isSafeInteger(character.id) || typeof character.name !== 'string' || !Array.isArray(character.completedEvents) ||
			!record(character.mood) || !record(character.personality) ||
			!character.firstMet || !Number.isFinite(new Date(character.firstMet).getTime())) throw new Error('Incomplete companion save');
		return { id: character.id as number, name: character.name as string };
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

// Keep the released v1 database untouched. Publish all its personas together
// only after the independently stored rows match the encrypted snapshot.
async function convertOriginal(source: Dexie) {
	let plan = await conversions.get('converting');
	if (!plan) {
		if (await Dexie.exists(CONVERTED_DB)) throw new Error('Existing conversion without a directory');
		const snapshot = await makeBackup(source, { id: ORIGINAL, name: m.app_profile_original() });
		const profiles: Profile[] = [];
		for (const member of snapshot.personas ?? []) {
			const id = profiles.length ? crypto.randomUUID() : ORIGINAL;
			profiles.push({ id, name: availableName(member.name, profiles) });
		}
		const catalog = parseCatalog({
			version: 1, revision: 1, active: ORIGINAL, activation: crypto.randomUUID(), converted: true, profiles
		});
		plan = await directory.transaction('rw', records, async () => {
			if ((await readRows()).some(row => row !== undefined)) throw new Error('Directory already changed');
			const existing = await conversions.get('converting');
			if (existing) return existing;
			const started = { catalog, backup: snapshot.id };
			await conversions.add(started, 'converting');
			return started;
		});
	}

	const next = parseCatalog(plan.catalog);
	if (!next.converted || next.active !== ORIGINAL || next.revision !== 1) throw new Error('Invalid conversion');
	await convertLegacy(plan.backup, next.profiles);
	for (const profile of next.profiles) await inspectProfile(profile.id, false, true);
	await directory.transaction('rw', records, async () => {
		const pending = await conversions.get('converting');
		if (!pending && (await records.get('active'))?.activation === next.activation) return;
		if (pending?.catalog.activation !== next.activation) throw new Error('Conversion changed');
		await assertCurrent(0, next);
		await records.bulkPut([next, next], ['active', 'mirror']);
		await conversions.delete('converting');
		for (const profile of next.profiles) setProfileState(profile.id, 'ready');
	});
	try { localStorage.setItem(DIRECTORY_SIGNAL, '1'); } catch { /* directory already committed */ }
}

// An original save can predate the directory. Remember its row ID too so
// a missing live read cannot turn an existing companion into a new install.
export async function startupDirectory() {
	const known = await readDirectory();
	const startup = known ? { catalog: known, expectedId: undefined } : await inspectOriginal();
	if (!startup.catalog) return startup;
	const catalog = await collectUnfinished(startup.catalog);
	const character = await validateDestination(catalog);
	return { catalog, expectedId: character.id };
}

// Preserve unfinished copies for explicit removal. Only the creator holds this
// lock while preparing a new profile. A killed window releases it automatically.
async function collectUnfinished(selected: Catalog) {
	if (!navigator.locks || !stagedIds().some(id => !selected.profiles.some(p => p.id === id))) {
		return selected;
	}
	return withCreationLock(async () => {
		const current = await readDirectory();
		if (!current) throw new Error('Lost companion directory');
		const profiles = [...current.profiles];
		for (const id of stagedIds()) {
			if (!profiles.some(p => p.id === id)) profiles.push(unfinished(id, profiles));
		}
		if (profiles.length === current.profiles.length) return current;
		await validateDestination(current);
		const next = {
			...current, profiles, revision: current.revision + 1,
			activation: current.activation || crypto.randomUUID()
		};
		await commitDirectory(current.revision, next);
		return next;
	});
}

function unfinished(id: string, profiles: Profile[]): Profile {
	return { id, name: availableName(m.app_profile_incomplete_copy(), profiles), archived: true, blocked: 'interrupted' };
}

async function inspectOriginal() {
	const inspect = async () => {
		const catalog = await readDirectory();
		if (catalog) return { catalog, expectedId: undefined };
		validateSettings(ORIGINAL);
		const original = await Dexie.exists(storageFor(ORIGINAL).indexedDb) ? await inspectProfile(ORIGINAL, true) : null;
		if (await conversionPending()) throw new Error('Incomplete conversion');
		return { catalog: await readDirectory(), expectedId: original?.id };
	};
	// The main window and overlay can start on the same frame.
	return navigator.locks ? navigator.locks.request(DIRECTORY_DB + '.upgrade', inspect) : inspect();
}

export async function validateDestination(catalog: Catalog) {
	const profile = catalog.profiles.find(p => p.id === catalog.active);
	if (!profile || profile.archived) throw new Error('Unavailable companion');
	const character = await inspectProfile(profile.id, false, catalog.converted);
	if (!character) throw new Error('Missing companion');
	validateSettings(profile.id);
	return character;
}

export async function conversionPending() {
	return !!await conversions.get('converting');
}

// Keep unreadable stores discoverable. When the two valid copies disagree,
// preserve both lists and ask which healthy save to open.
export async function recoveryOptions(originalName: string) {
	// A retry must finish the same conversion. A partial copy cannot become
	// active through the recovery picker.
	if (await conversions.get('converting')) throw new Error('Incomplete conversion');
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
		// Some desktop WebViews cannot enumerate databases. These IDs also
		// locate known companions there. Each candidate still has to open.
		const ids = new Set(recordedIds());
		const databases = await indexedDB.databases?.().catch(() => undefined);
		if (!databases && !ids.size) throw new Error('Cannot safely enumerate the existing profiles');
		for (const { name } of databases ?? []) {
			if (!name?.startsWith(PROFILE_PREFIX) || !name.endsWith('.utsuwa-db')) continue;
			const id = name.slice(PROFILE_PREFIX.length, -'.utsuwa-db'.length);
			if (isProfileId(id)) ids.add(id);
		}
		for (const id of ids) if (id !== ORIGINAL) profiles.push({ id, name: id });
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
	const converted = copies.some(copy => copy.converted) || (!copies.length && await Dexie.exists(CONVERTED_DB));
	for (const id of stagedIds()) {
		if (!profiles.some(p => p.id === id)) profiles.push(unfinished(id, profiles));
	}
	const available: Profile[] = [];
	for (const profile of profiles) {
		const state = profileState(profile.id);
		// Without either directory record, a complete-looking database could
		// still be midway through a restore. The released original predates
		// these receipts and opens in place.
		const needsReceipt = !copies.length && (profile.id !== ORIGINAL || converted);
		if (state !== 'ready' && (needsReceipt || state !== null)) {
			profile.archived = true;
			profile.blocked ??= state === 'erase' ? 'deleting' : 'interrupted';
			if (profile.name === profile.id) profile.name = availableName(m.app_profile_incomplete_copy(), profiles);
		}
		if (profile.archived) continue;
		try {
			const character = await inspectProfile(profile.id, false, converted);
			if (!character) continue;
			if (!copies.length) profile.name = availableName(character.name, profiles.filter(p => p.id !== profile.id));
			validateSettings(profile.id);
			available.push(profile);
		} catch { /* never remove an unreadable store */ }
	}
	const revision = Math.max(0, ...copies.map(c => c.revision));
	return { profiles, available, revision, converted, fingerprint: JSON.stringify(raw) };
}

export async function confirmRecovery(
	options: Awaited<ReturnType<typeof recoveryOptions>>,
	profile: Profile
) {
	const profiles = [...options.profiles];
	if (!profiles.some(p => p.id === profile.id)) profiles.push(profile);
	const next = parseCatalog({
		version: 1, active: profile.id, activation: crypto.randomUUID(),
		revision: options.revision + 1, profiles, converted: options.converted || undefined
	});
	await validateDestination(next);
	await directory.transaction('rw', records, async () => {
		const raw = await readRows();
		if (await conversions.get('converting') || JSON.stringify(raw) !== options.fingerprint) throw new Error('Recovery already in progress');
		for (const [index, row] of raw.entries()) {
			if (row !== undefined) await records.put(row, 'before-recovery-' + next.activation + '-' + index);
		}
		await records.delete('changing');
		await records.bulkPut([next, next], ['active', 'mirror']);
		setProfileState(next.active, 'ready');
	});
	try { localStorage.setItem(DIRECTORY_SIGNAL, String(next.revision)); } catch { /* safe to reload */ }
}
