import { getLocaleForUrl, getStrategyForUrl, overwriteGetLocale } from '$lib/paraglide/runtime';
import { profilesEnabled, profileSession } from '$lib/profiles/runtime';
import { ORIGINAL } from '$lib/profiles/catalog';
import { bindStorage } from '$lib/db/storage-inventory';

// Kit awaits init before loading route modules. Several stores open their
// database during import, so a layout effect would already be too late.
export async function init() {
	// Paraglide's default first read writes the inferred language to storage.
	// A full store must still open the app and recovery. Only the Settings
	// picker needs to persist a choice. Keep using the same route strategies.
	if (getStrategyForUrl(location.href).includes('localStorage')) {
		overwriteGetLocale(() => getLocaleForUrl(location.href));
	}
	if (!profilesEnabled) return;
	try {
		const { startupDirectory } = await import('$lib/profiles/directory');
		const { catalog, expectedId } = await startupDirectory();
		profileSession.catalog = catalog;
		profileSession.expectedCharacterId = expectedId;
		bindStorage(catalog?.active ?? ORIGINAL, catalog?.activation ?? '', catalog?.converted);

		// The backup list can finish before the live character read. Keep
		// edit, switch and restore controls off screen until that read succeeds.
		const { characterStore } = await import('$lib/stores/character.svelte');
		await characterStore.initialLoad;
		if (!characterStore.isReady) {
			characterStore.haltSaves();
			throw new Error('Active companion did not load');
		}
	} catch (error) {
		// Parse errors can contain a fragment of the saved connection.
		console.error('Could not open companion data');
		const { mount } = await import('svelte');
		const { default: Recovery } = await import('$lib/profiles/Recovery.svelte');
		const { LegacySessionConflict } = await import('$lib/profiles/legacy');
		mount(Recovery, { target: document.body, props: { sessionConflict: error instanceof LegacySessionConflict } });
		// Recovery deliberately keeps the normal startup code from running.
		await new Promise<never>(() => {});
	}
}
