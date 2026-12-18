import { db, type DBCharacterState } from '$lib/db';
import type { CharacterState } from '$lib/types/character';
import { createDefaultCharacterState } from '$lib/engine/character-defaults';
import { mergeCharacterStates } from './character-merge';
import { profilesEnabled, profileSession } from '$lib/profiles/runtime';

// A live window stays bound to the row it opened. A legitimate replacement
// starts a new window session after the verified backup and import finish.
function checkCharacter(row?: DBCharacterState) {
	const expected = profileSession.expectedCharacterId;
	if (expected !== undefined && row?.id !== expected) {
		throw new Error('The active companion changed in storage');
	}
}

/**
 * Get the single character state from IndexedDB.
 * Returns the first (and only) record, or creates a default if none exists.
 */
export async function getCharacterState(): Promise<CharacterState> {
	const state = await db.characterStates.toCollection().first();
	checkCharacter(state);

	if (state) {
		if (profilesEnabled) profileSession.expectedCharacterId = state.id;
		return deserializeCharacterState(state);
	}

	// Return default state (not saved until explicitly saved)
	return createDefaultCharacterState() as CharacterState;
}

/**
 * Save the character state to IndexedDB (single record model).
 * Merges into the existing record rather than blindly overwriting it, so a
 * window holding a stale snapshot can't erase progress another window already
 * persisted. The rw transaction makes read-merge-write atomic across windows.
 */
export async function saveCharacterState(state: CharacterState): Promise<number> {
	const savedId = await db.transaction('rw', db.characterStates, async () => {
		const existing = await db.characterStates.toCollection().first();
		checkCharacter(existing);

		if (existing && existing.id !== undefined) {
			const merged = mergeCharacterStates(deserializeCharacterState(existing), state);
			await db.characterStates.put({ ...serializeCharacterState(merged), id: existing.id });
			return existing.id;
		}

		// A missing read in a second window must not add a second character.
		if (profilesEnabled && await db.characterStates.count()) throw new Error('Missing companion during save');
		const id = await db.characterStates.add(serializeCharacterState(state));
		return id as number;
	});
	if (profilesEnabled) profileSession.expectedCharacterId = savedId;
	return savedId;
}

/**
 * Delete all character state data (used for reset).
 */
export async function deleteCharacterState(): Promise<void> {
	if (profilesEnabled) throw new Error('Desktop resets require a verified backup');
	await db.characterStates.clear();
}

// Serialize dates for storage
function serializeCharacterState(state: CharacterState): Omit<DBCharacterState, 'id'> {
	return {
		...state,
		lastInteraction: state.lastInteraction ? new Date(state.lastInteraction) : null,
		lastDecayAt: state.lastDecayAt ? new Date(state.lastDecayAt) : null,
		firstMet: new Date(state.firstMet),
		createdAt: new Date(state.createdAt),
		updatedAt: new Date()
	};
}

// Deserialize dates from storage
function deserializeCharacterState(state: DBCharacterState): CharacterState {
	return {
		...state,
		lastInteraction: state.lastInteraction ? new Date(state.lastInteraction) : null,
		lastDecayAt: state.lastDecayAt ? new Date(state.lastDecayAt) : null,
		firstMet: new Date(state.firstMet),
		createdAt: new Date(state.createdAt),
		updatedAt: new Date(state.updatedAt)
	} as CharacterState;
}
