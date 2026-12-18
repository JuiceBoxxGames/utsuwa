import { db, type DBCharacterState } from '$lib/db';
import { saveToDownloads } from '$lib/utils/save-to-downloads';
import { characterStore, STORAGE_CLEARING, STORAGE_CLEARED } from '$lib/stores/character.svelte';
import localforage from 'localforage';
import { clearLookFiles } from '$lib/services/storage/looks';
import {
	partitionNewRecords,
	factKey,
	turnKey,
	eventKey,
	importSessions,
	remapSessionIds,
	mergeEventMarkers
} from './import-dedup';
import { listClearTargets, STORAGE_INVENTORY } from './storage-inventory';
import { clampCharacterStats } from '$lib/engine/state-updates';
import type { CharacterState } from '$lib/types/character';
import { createDefaultCharacterState } from '$lib/engine/character-defaults';
import type { Fact, SessionSummary, ConversationTurn } from '$lib/types/memory';
import type { CompletedEventRecord } from '$lib/types/events';
import { profilesEnabled } from '$lib/profiles/runtime';
import { SAVE_FILE_VERSION, saveFileChoices, validateSaveFile, type SaveFile, type LegacySaveFile } from './save-file';
export { SAVE_FILE_VERSION, validateSaveFile, type SaveFile, type LegacySaveFile };

const activeDatabase = db;

export interface SaveFilePreview {
	version: string;
	exportedAt: Date;
	appVersion: string;
	counts: {
		facts: number;
		sessions: number;
		conversationTurns: number;
		completedEvents: number;
	};
	characterName: string;
}

export async function exportSave(): Promise<SaveFile> {
	const [characterStates, facts, sessions, conversationTurns, completedEvents] = await db.transaction(
		'r', db.tables, () => Promise.all([
			db.characterStates.toArray(),
			db.facts.toArray(),
			db.sessions.toArray(),
			db.conversationTurns.toArray(),
			db.completedEvents.toArray()
		])
	);

	// Get the single character state (or use current store state). Runes are
	// not available in a plain .ts module, so unwrap the store proxy the same
	// way the file itself is serialised.
	const characterState = characterStates[0] || JSON.parse(JSON.stringify(characterStore.state));

	// Remove IndexedDB auto-increment ids and derived data (embeddings) from export.
	// Session ids stay: turns reference them, and import remaps both together.
	const { id: _charId, ...cleanCharacter } = characterState as CharacterState & { id?: number };
	const cleanFacts = facts.map(({ id: _id, embedding: _embedding, ...rest }) => rest) as Fact[];
	const cleanSessions = sessions as SessionSummary[];
	const cleanTurns = conversationTurns.map(({ id: _id, ...rest }) => rest) as ConversationTurn[];
	const cleanEvents = completedEvents.map(
		({ id: _id, ...rest }) => rest
	) as CompletedEventRecord[];

	return {
		version: SAVE_FILE_VERSION,
		exportedAt: new Date().toISOString(),
		appVersion: import.meta.env.VITE_APP_VERSION,
		data: {
			character: cleanCharacter as CharacterState,
			facts: cleanFacts,
			sessions: cleanSessions,
			conversationTurns: cleanTurns,
			completedEvents: cleanEvents
		}
	};
}

export async function importSave(
	saveFile: SaveFile | LegacySaveFile,
	mode: 'merge' | 'replace',
	db = activeDatabase
): Promise<{ imported: number; skipped: number }> {
	const choices = saveFileChoices(saveFile);
	if (choices.length !== 1) throw new Error('Choose one companion to import');
	saveFile = choices[0];
	let imported = 0;
	let skipped = 0;

	const isV2 = saveFile.version.startsWith('2.');

	// Insert a collection with merge-mode dedup. In merge mode existing records
	// are keyed first so re-importing the same save is a no-op; replace mode starts
	// from empty (tables cleared) but still dedupes within the incoming file.
	async function importCollection<T>(
		table: {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			add: (r: T) => Promise<any>;
			toArray: () => Promise<T[]>;
		},
		records: T[],
		keyOf: (r: T) => string
	): Promise<void> {
		const existingKeys =
			mode === 'merge' ? new Set((await table.toArray()).map(keyOf)) : new Set<string>();
		const { toAdd, skipped: dupes } = partitionNewRecords(records, keyOf, existingKeys);
		for (const record of toAdd) {
			await table.add(record);
		}
		imported += toAdd.length;
		skipped += dupes;
	}

	// Sessions land on fresh auto-increment ids (clear() doesn't reset the
	// counter, and merge mode can't reuse ids anyway), so turns are remapped to
	// the new ids instead of trying to preserve the old ones.
	async function importSessionsAndTurns(
		sessions: SessionSummary[],
		turns: ConversationTurn[]
	): Promise<void> {
		const existing = mode === 'merge' ? await db.sessions.toArray() : [];
		const result = await importSessions(sessions, existing, (s) => db.sessions.add(s) as Promise<number>);
		imported += result.added;
		skipped += result.skipped;
		await importCollection(db.conversationTurns, remapSessionIds(turns, result.idMap), turnKey);
	}

	async function mergeMarkersInto(existing: DBCharacterState, incoming: unknown) {
		const merged = mergeEventMarkers(existing.completedEvents, incoming);
		if (merged && existing.id !== undefined) {
			await db.characterStates.update(existing.id, { completedEvents: merged });
		}
	}

	// Wrap the whole import in one transaction so a mid-import failure rolls back
	// instead of leaving cleared tables with partially-written data.
	await db.transaction(
		'rw',
		db.tables,
		async () => {
			if (mode === 'replace') {
				// A reminder from a replaced session could otherwise send its text
				// to a different persona. Desktop saves it in the verified backup.
				await Promise.all([
					db.characterStates.clear(),
					db.facts.clear(),
					db.sessions.clear(),
					db.conversationTurns.clear(),
					db.completedEvents.clear(),
					...(profilesEnabled ? [db.reminders.clear()] : [])
				]);
			}

			if (isV2) {
				// V2 format - single character
				const v2File = saveFile as SaveFile;

				const { id: _id, ...character } = clampCharacterStats(v2File.data.character);
				if (mode === 'replace') {
					await db.characterStates.add(character);
					imported++;
				} else {
					// Merge mode - keep the existing character, but take the file's event
					// markers since its completedEvents records are imported below
					const existing = await db.characterStates.toCollection().first();
					if (!existing) {
						await db.characterStates.add(character);
						imported++;
					} else {
						await mergeMarkersInto(existing, character.completedEvents);
						skipped++;
					}
				}

				await importCollection(db.facts, v2File.data.facts, factKey);
				await importSessionsAndTurns(v2File.data.sessions, v2File.data.conversationTurns);
				await importCollection(db.completedEvents, v2File.data.completedEvents, eventKey);
			} else {
				// A legacy choice has at most one card and one matching state.
				const v1File = saveFile as LegacySaveFile;

				const firstCharState = v1File.data.characterStates?.[0];
				const firstPersona = v1File.data.personas?.[0];

				if (firstCharState || firstPersona) {
					const existing = await db.characterStates.toCollection().first();
					if (!existing || mode === 'replace') {
						const defaults = createDefaultCharacterState();
						const importedState = Object.fromEntries(
							Object.keys(defaults).filter(key => firstCharState?.[key] != null)
								.map(key => [key, firstCharState![key]])
						);
						const mergedState = {
							...defaults, ...importedState,
							name: firstPersona?.name || firstCharState?.name || defaults.name,
							systemPrompt: firstPersona?.systemPrompt ?? firstCharState?.systemPrompt ?? defaults.systemPrompt,
							extensions: firstPersona?.extensions ?? firstCharState?.extensions ?? {},
							appMode: firstCharState?.appMode === 'companion' ? 'companion' : 'dating_sim',
							updatedAt: new Date()
						};
						await db.characterStates.add(clampCharacterStats(mergedState as CharacterState));
						imported++;
					} else {
						await mergeMarkersInto(existing, firstCharState?.completedEvents);
						skipped++;
					}
				}

				// Import facts/sessions/turns/events (cast from legacy format)
				await importCollection(db.facts, v1File.data.facts as unknown as Fact[], factKey);
				await importSessionsAndTurns(
					v1File.data.sessions as unknown as SessionSummary[],
					v1File.data.conversationTurns as unknown as ConversationTurn[]
				);
				await importCollection(
					db.completedEvents,
					v1File.data.completedEvents as unknown as CompletedEventRecord[],
					eventKey
				);
			}
		}
	);

	// Reload character store to pick up imported data
	if (db === activeDatabase && !profilesEnabled) await characterStore.loadState();

	return { imported, skipped };
}

export function getSaveFilePreview(saveFile: SaveFile | LegacySaveFile): SaveFilePreview {
	const isV2 = saveFile.version.startsWith('2.');

	let characterName = 'Utsuwa';
	if (isV2) {
		const v2 = saveFile as SaveFile;
		characterName = v2.data.character?.name || 'Utsuwa';
	} else {
		const v1 = saveFile as LegacySaveFile;
		const name = v1.data.personas?.[0]?.name || v1.data.characterStates?.[0]?.name;
		characterName = typeof name === 'string' && name ? name : 'Utsuwa';
	}

	return {
		version: saveFile.version,
		exportedAt: new Date(saveFile.exportedAt),
		appVersion: saveFile.appVersion || 'unknown',
		counts: {
			facts: saveFile.data.facts?.length ?? 0,
			sessions: saveFile.data.sessions?.length ?? 0,
			conversationTurns: saveFile.data.conversationTurns?.length ?? 0,
			completedEvents: saveFile.data.completedEvents?.length ?? 0
		},
		characterName
	};
}

export async function downloadSaveFile(
	saveFile: SaveFile
): Promise<{ filename: string; savedToDownloads: boolean }> {
	const json = JSON.stringify(saveFile, null, 2);
	const blob = new Blob([json], { type: 'application/json' });

	// Desktop writes directly to Downloads. Two companions may be exported
	// within the same minute, and profile names should stay out of file paths.
	const stamp = new Date().toISOString().replace('T', '-').replaceAll(':', '').replace('.', '-');
	const filename = `utsuwa-save-${stamp}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(16)}.json`;
	const savedToDownloads = await saveToDownloads(filename, blob);
	return { filename, savedToDownloads };
}

export async function clearAllData(): Promise<void> {
	if (profilesEnabled) throw new Error('Desktop resets require a confirmed companion and backup');
	// Other windows (the desktop overlay, extra tabs) stop saving first so they
	// can't write their in-memory state back over the wipe, then reload after it.
	const channel =
		typeof BroadcastChannel !== 'undefined'
			? new BroadcastChannel(STORAGE_INVENTORY.broadcast.character)
			: null;
	characterStore.haltSaves();
	channel?.postMessage(STORAGE_CLEARING);

	const targets = listClearTargets(Object.keys(localStorage));
	await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((t) => t.clear())));
	await clearLookFiles(STORAGE_INVENTORY);
	await Promise.all(targets.localforage.map((store) => localforage.createInstance(store).clear()));
	for (const key of targets.localStorage) localStorage.removeItem(key);

	channel?.postMessage(STORAGE_CLEARED);
	channel?.close();
	window.location.reload();
}
