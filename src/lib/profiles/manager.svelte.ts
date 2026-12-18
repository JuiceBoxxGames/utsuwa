import { m } from '$lib/paraglide/messages';
import { getLocale, setLocale, type Locale } from '$lib/paraglide/runtime';
import { db } from '$lib/db';
import { exportSave, type SaveFile } from '$lib/db/export';
import { STORAGE_INVENTORY, listProfileTargets, storageFor } from '$lib/db/storage-inventory';
import { createDefaultCharacterState } from '$lib/engine/character-defaults';
import localforage from 'localforage';
import { clearLookFiles } from '$lib/services/storage/looks';
import { isQuotaError } from '$lib/services/storage/quota';
import { characterStore } from '$lib/stores/character.svelte';
import { chatDraftStore } from '$lib/stores/chat-draft.svelte';
import { flushPendingTurns } from '$lib/engine/memory-session';
import { mcpStore } from '$lib/stores/mcp.svelte';
import { chatStore } from '$lib/stores/chat.svelte';
import { settingsStore } from '$lib/stores/settings.svelte';
import { sttStore } from '$lib/stores/stt.svelte';
import { ttsStore } from '$lib/stores/tts.svelte';
import { reminderStore } from '$lib/stores/reminders.svelte';
import { vrmGalleryStore } from '$lib/stores/vrm-gallery.svelte';
import { catalogFor, sameName, updateCatalog, ORIGINAL, type Catalog, type ManageProfile } from './catalog';
import { coordinate, SwitchFailure, type Failure } from './coordination';
import { beginDataChange, commitDirectory, readDirectory } from './directory';
import { discardProfile, stageProfile, type NewProfile } from './data';
import { makeBackup } from './backup';
import { rememberTranscript, restoreTranscript } from './transcript';
import { pendingSettings } from './pending-settings.svelte';
import { profilesEnabled, profileSession } from './runtime';

const errors: Record<Failure, () => string> = {
	busy: m.app_profile_busy,
	photos: m.app_profile_photos,
	save: m.app_profile_save_failed,
	peer: m.app_profile_peer_error,
	destination: m.app_profile_unavailable,
	backup: m.app_profile_backup_error,
	remove: m.app_profile_remove_failed,
	name: m.app_profile_duplicate
};

export function profileError(error: unknown) {
	if (isQuotaError(error)) return m.app_storage_full();
	return errors[error instanceof SwitchFailure ? error.kind : 'destination']();
}

let catalog = $state.raw<Catalog | null>(profileSession.catalog);
const initialActivation = profileSession.catalog?.activation ?? '';
const initialLanguage = profilesEnabled ? getLocale() : undefined;
const current = $derived(catalog ?? catalogFor(characterStore.name, vrmGalleryStore.activeModelId ?? undefined));
let busy = $state(false);
let reloading = false;
let transcriptReady: Promise<void> | undefined;
let coordinator: ReturnType<typeof coordinate> | undefined;

async function pause(remote: boolean) {
	// Wait for a poll that's already claiming a reminder. If it started a
	// reply, the same busy guard as a user message now applies.
	if (reminderStore.currentPoll) {
		try { await reminderStore.currentPoll; }
		catch { throw new SwitchFailure('save'); }
	}
	if (chatStore.isLoading || mcpStore.pendingConfirmation || sttStore.isListening || sttStore.isTranscribing ||
		profileSession.pending || (remote && document.querySelector('[role=dialog][data-state=open]'))) {
		throw new SwitchFailure('busy');
	}
	if (chatDraftStore.pending.length) throw new SwitchFailure('photos');
	if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
	if (profileSession.pending) throw new SwitchFailure('busy');
	profileSession.paused = busy = true;
	document.body.inert = true;
	try {
		pendingSettings.retry();
		chatDraftStore.rememberDraft();
		await flushPendingTurns();
		await transcriptReady;
		await rememberTranscript();
		await characterStore.flushForSwitch();
		await vrmGalleryStore.whenReady();
		// The user may have opened Character directly on a first install.
		if (!catalog && !await db.characterStates.count()) {
			await characterStore.save(true);
			await characterStore.flushForSwitch();
		}
	} catch { throw new SwitchFailure('save'); }
}

function resume() {
	if (reloading) return;
	// Keep this cursor only when a switch is actually reloading the window.
	try { sessionStorage.removeItem(STORAGE_INVENTORY.sessionTranscript); } catch { /* no cursor */ }
	document.body.inert = false;
	profileSession.paused = busy = false;
}

function reload() {
	if (reloading) return;
	reloading = true;
	profileSession.paused = busy = true;
	document.body.inert = true;
	characterStore.haltSaves();
	ttsStore.stop();
	window.location.reload();
}

async function sync() {
	try {
		const next = await readDirectory();
		// On WebView2 the storage event may arrive while this read is in
		// flight. Compare the language after the last await before resuming.
		if (getLocale() !== initialLanguage) return reload();
		if (next && catalog) {
			for (const old of catalog.profiles) {
				if (!next.profiles.some(p => p.id === old.id)) {
					sessionStorage.removeItem(storageFor(old.id).sessionDraft);
					sessionStorage.removeItem(storageFor(old.id).sessionTranscript);
				}
			}
		}
		if ((next?.activation ?? '') !== initialActivation || (!next && catalog)) {
			if (next?.active === current.active && next.discardDraft) {
				sessionStorage.removeItem(STORAGE_INVENTORY.sessionDraft);
				sessionStorage.removeItem(STORAGE_INVENTORY.sessionTranscript);
			}
			reload();
		}
		else if (next && next.revision > (catalog?.revision ?? 0)) catalog = next;
	} catch {
		// A broken directory must go through the read-only recovery screen.
		reload();
	}
}

function start() {
	if (!profilesEnabled) return;
	// A missing or malformed UI cursor cannot damage the durable history.
	transcriptReady = restoreTranscript().catch(() => {});
	coordinator = coordinate({ activation: () => initialActivation, pause, resume, sync });
	return () => {
		coordinator?.close();
		coordinator = undefined;
	};
}

function exclusive(work: Parameters<ReturnType<typeof coordinate>['run']>[0]) {
	if (!coordinator || reloading) throw new SwitchFailure('busy');
	return coordinator.run(work);
}

// Language changes reload both WebViews. Flush pending writes, drafts and
// visible chat IDs first, just as we do when changing companions.
async function changeLanguage(language: Locale) {
	await exclusive(async () => {
		await setLocale(language, { reload: false });
		if (getLocale() !== language) throw new SwitchFailure('save');
	});
}

function checkName(name: string, except?: string) {
	if (!name.trim() || name.trim().length > 64 || current.profiles.some(p => p.id !== except && sameName(p.name, name))) {
		throw new SwitchFailure('name');
	}
}

async function backup(beforeOverwrite = false) {
	try {
		const profile = current.profiles.find(p => p.id === current.active)!;
		await makeBackup(db, { ...profile, avatar: vrmGalleryStore.activeModelId ?? undefined }, beforeOverwrite);
	} catch { throw new SwitchFailure('backup'); }
}

async function exportCurrent() {
	let result: SaveFile | undefined;
	await exclusive(async () => { result = await exportSave(); });
	if (!result) throw new SwitchFailure('save');
	return result;
}

async function registerOriginal() {
	if (!catalog) {
		const first = { ...current, revision: 1 };
		await commitDirectory(0, first);
		catalog = first;
	}
	return catalog;
}

async function create(draft: NewProfile) {
	checkName(draft.name);
	await exclusive(async verify => {
		if (current.profiles.length === 1) await backup();
		const base = await registerOriginal();
		await stageProfile(draft, async profile => {
			const next = updateCatalog(base, { type: 'add', profile });
			await verify(next);
			await commitDirectory(base.revision, next);
		});
	});
}

async function change(command: ManageProfile) {
	if (command.type === 'rename') checkName(command.name, command.id);
	await exclusive(async verify => {
		const base = current;
		if (command.type === 'remove') {
			// A partial removal must stay visible for retry. Never let either
			// window open or restore its partially removed data.
			const marked = updateCatalog(base, { ...command, type: 'deleting' });
			await commitDirectory(base.revision, marked);
			try { await discardProfile(command.id); }
			catch { throw new SwitchFailure('remove'); }
			await commitDirectory(marked.revision, updateCatalog(marked, command));
			return;
		}
		const next = updateCatalog(base, command);
		if (command.type === 'activate') await verify(next);
		await commitDirectory(base.revision, next);
	});
}

// Cross-database changes cannot share an IndexedDB transaction. Verify a
// recovery copy first, and force both windows to discard stale state on exit.
async function changeData(work: () => Promise<void>, operation: 'merge' | 'replace' | 'reset') {
	await exclusive(async verify => {
		await backup(true);
		const base = await registerOriginal();
		const next = updateCatalog(base, { type: 'activate', id: base.active });
		if (operation !== 'merge') next.discardDraft = true;
		await verify(next);
		await beginDataChange(base.revision, next);
		await work();
		await verify(next);
		await commitDirectory(base.revision, next, true);
	});
}

async function reset() {
	if (current.active === ORIGINAL) settingsStore.keepDeviceHotkeys();
	await changeData(async () => {
		const targets = listProfileTargets(STORAGE_INVENTORY, Object.keys(localStorage));
		await db.transaction('rw', db.tables, async () => {
			await Promise.all(db.tables.map(table => table.clear()));
			await db.characterStates.add(createDefaultCharacterState());
		});
		await clearLookFiles(STORAGE_INVENTORY);
		for (const store of targets.localforage) await localforage.createInstance(store).clear();
		for (const key of targets.localStorage) localStorage.removeItem(key);
	}, 'reset');
}

export const profileManager = {
	get active() { return current.profiles.find(p => p.id === current.active)!; },
	get profiles() { return current.profiles; },
	get visible() { return current.profiles.filter(p => !p.archived); },
	get original() { return current.active === ORIGINAL; },
	get busy() { return busy; },
	start, create, change, changeLanguage, changeData, reset, exportCurrent,
	backup: () => exclusive(() => backup())
};
