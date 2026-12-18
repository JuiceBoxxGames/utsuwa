import Dexie from 'dexie';
import localforage from 'localforage';
import { clearLookFiles } from '$lib/services/storage/looks';
import { UtsuwaDatabase } from '$lib/db/database';
import { listProfileTargets, storageFor } from '$lib/db/storage-inventory';
import { createDefaultCharacterState } from '$lib/engine/character-defaults';
import type { AppMode } from '$lib/types/character';
import { pauseRestoredActions } from './restored-actions';
import { restoreBackup } from './backup';
import { ORIGINAL, type Profile } from './catalog';
import { inspectProfile } from './directory';
import { profileState, setProfileState, withCreationLock } from './profile-state';

export type NewProfile = {
	name: string;
	avatar: string;
	mode: AppMode;
	provider?: { id: string; apiKey?: string; baseUrl?: string };
} | { name: string; backup: string; member?: number } | {
	name: string;
	// Recovery uses this module before a live database is bound. The file
	// picker supplies the importer so recovery never initializes chat stores.
	importInto(destination: UtsuwaDatabase): Promise<unknown>;
};

export async function discardProfile(id: string) {
	if (id === ORIGINAL) throw new Error('Protected original save');
	if (profileState(id) !== 'stage') setProfileState(id, 'erase');
	const storage = storageFor(id);
	const targets = listProfileTargets(storage, Object.keys(localStorage));
	for (const key of targets.localStorage) localStorage.removeItem(key);
	sessionStorage.removeItem(storage.sessionDraft);
	sessionStorage.removeItem(storage.sessionTranscript);
	await clearLookFiles(storage);
	await Dexie.delete(storage.indexedDb);
	for (const asset of targets.localforage) {
		await localforage.dropInstance({ name: asset.name });
	}
	setProfileState(id, null);
}

// No changes to the live directory until the new stores can be read back.
type Publish = (profile: Profile) => Promise<void>;
export function stageProfile(draft: NewProfile, publish: Publish) {
	return withCreationLock(() => prepareProfile(draft, publish));
}

async function prepareProfile(draft: NewProfile, publish: Publish) {
	const id = crypto.randomUUID();
	const names = storageFor(id);
	const profile: Profile = { id, name: draft.name.trim() };
	if (profileState(id) !== null || await Dexie.exists(names.indexedDb)) throw new Error('Profile already exists');
	setProfileState(id, 'stage');
	const destination = new UtsuwaDatabase(names);
	try {
		if ('backup' in draft) {
			await restoreBackup(draft.backup, destination, id, draft.member);
			await pauseRestoredActions(destination, id);
		} else if ('importInto' in draft) {
			await draft.importInto(destination);
		} else {
			const state = createDefaultCharacterState();
			state.name = profile.name;
			// The existing default prompt names Utsuwa literally. Newly created
			// companions follow the editable character name, including later edits.
			state.systemPrompt = state.systemPrompt.replace('named Utsuwa', 'named {{char}}');
			state.appMode = draft.mode;
			if (draft.mode === 'companion') state.relationshipStage = 'companion';
			state.lastInteraction = new Date();
			await destination.characterStates.add(state);
			const gallery = localforage.createInstance(names.localforage.vrm);
			await gallery.setItem('active-model-id', draft.avatar);
			if (await gallery.getItem('active-model-id') !== draft.avatar) throw new Error('Avatar save failed');
			profile.avatar = draft.avatar;
			// Copy only the selected connection. No model, voice, cached model
			// metadata, generation options or other providers follow it.
			if (draft.provider) {
				const { id: provider, apiKey, baseUrl } = draft.provider;
				const settings = JSON.stringify({
					addedProviders: { [provider]: true },
					providerConfigs: { [provider]: { apiKey, baseUrl } }
				});
				localStorage.setItem(names.localStorage.settings, settings);
				if (localStorage.getItem(names.localStorage.settings) !== settings) throw new Error('Provider save failed');
			}
		}
		await inspectProfile(id);
		destination.close();
		await publish(profile);
	} catch (error) {
		destination.close();
		await discardProfile(id).catch(() => {});
		throw error;
	}
}
