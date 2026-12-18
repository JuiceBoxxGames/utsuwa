import { profilesEnabled } from '../profiles/runtime.ts';
import { isProfileId, ORIGINAL } from '../profiles/catalog.ts';

// The old desktop reset clears every localStorage key starting with "utsuwa-".
// New profiles and the directory must also survive a downgrade to that build.
export const DIRECTORY_DB = 'utsuwa.profiles.v1';
export const PROFILE_STATE_PREFIX = 'utsuwa.profiles.state.';
export const DIRECTORY_SIGNAL = 'utsuwa.profiles.revision';
export const PROFILE_CHANNEL = 'utsuwa.profiles.switch';
export const DEVICE_HOTKEYS = 'utsuwa.device.hotkeys';
export const PROFILE_PREFIX = 'utsuwa.profile.';
// Schema 1 allowed multiple personas. Leave that database intact on desktop.
export const CONVERTED_DB = 'utsuwa.profiles.converted-v1';

const shared = {
	overlayPosition: 'utsuwa-overlay-position',
	overlaySize: 'utsuwa-overlay-size',
	overlayLocked: 'utsuwa-overlay-locked',
	imagePanelRect: 'utsuwa-image-panel-rect',
	// Read before hydration by src/app.html.
	colorMode: 'colorMode'
};

export function storageFor(id: string, activation = '', converted = false) {
	if (!isProfileId(id)) throw new Error('Invalid companion ID');
	const prefix = id === ORIGINAL ? '' : PROFILE_PREFIX + id + '.';
	const channel = (name: string) => prefix + name + (activation ? '.' + activation : '');
	return {
		indexedDb: id === ORIGINAL && converted ? CONVERTED_DB : prefix + 'utsuwa-db',
		lookDirectory: prefix + 'utsuwa-looks-v1',
		localforage: {
			vrm: { name: prefix + 'utsuwa-vrm', storeName: 'models' },
			keepsakes: { name: prefix + 'utsuwa-keepsakes', storeName: 'images' },
			backgrounds: { name: prefix + 'utsuwa-backgrounds', storeName: 'images' },
			animations: { name: prefix + 'utsuwa-animations', storeName: 'files' }
		},
		localStorage: {
			...shared,
			settings: prefix + 'utsuwa-settings',
			mcp: prefix + 'utsuwa-mcp-v1',
			pausedReminders: prefix + 'utsuwa-paused-reminders',
			display: prefix + 'utsuwa-display',
			animations: prefix + 'utsuwa-animations',
			imagePrivacyAck: prefix + 'utsuwa-image-privacy-ack',
			imageSearchTool: prefix + 'utsuwa-image-search-tool-v1',
			legacyPersonaCards: prefix + 'utsuwa-persona-cards',
			legacyPersonaActiveId: prefix + 'utsuwa-persona-active-id'
		},
		localStorageModulePrefix: prefix + 'utsuwa-module-',
		sessionDraft: prefix + 'utsuwa-draft',
		sessionTranscript: prefix + 'utsuwa-transcript',
		broadcast: {
			character: channel('utsuwa-character-state'),
			reminders: channel('utsuwa-reminders'),
			memory: channel('utsuwa-memory'),
			images: channel('utsuwa-images'),
			wardrobe: channel('utsuwa-wardrobe'),
			avatar: channel('vrm:model-changed')
		}
	};
}

export type Inventory = ReturnType<typeof storageFor>;

// The client hook runs before the root layout imports any stores. Switching
// always boots a new document. Late callbacks retain their original binding.
// Fail closed if a future import tries to open storage before the directory
// resolves. Recovery and upgrades use an explicit storageFor(id) instead.
export let STORAGE_INVENTORY: Inventory = profilesEnabled
	? new Proxy({} as Inventory, { get() { throw new Error('Companion storage is not ready'); } })
	: storageFor(ORIGINAL);
let bound = false;
export function bindStorage(id: string, activation: string, converted = false) {
	if (bound) throw new Error('A window cannot change storage while running');
	STORAGE_INVENTORY = storageFor(id, activation, converted);
	bound = true;
}

export function listProfileTargets(inventory: Inventory, keys: Iterable<string>) {
	const owned = new Set(Object.values(inventory.localStorage));
	for (const key of Object.values(shared)) owned.delete(key);
	if (inventory.indexedDb === CONVERTED_DB) {
		owned.delete(inventory.localStorage.legacyPersonaCards);
		owned.delete(inventory.localStorage.legacyPersonaActiveId);
	}
	return {
		localforage: Object.values(inventory.localforage),
		localStorage: [...keys].filter(key => owned.has(key) || key.startsWith(inventory.localStorageModulePrefix))
	};
}

// Only the legacy single-companion web app clears device preferences.
export function listClearTargets(localStorageKeys: Iterable<string>) {
	if (bound) return listProfileTargets(STORAGE_INVENTORY, localStorageKeys);
	return {
		localforage: Object.values(STORAGE_INVENTORY.localforage),
		localStorage: [...localStorageKeys].filter(
			(key) => key.startsWith('utsuwa-') || key === STORAGE_INVENTORY.localStorage.colorMode
		)
	};
}
