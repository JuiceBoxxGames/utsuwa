import { profilesEnabled, profileSession } from '$lib/profiles/runtime';
import { ORIGINAL } from '$lib/profiles/catalog';
import { bindStorage } from '$lib/db/storage-inventory';

// Kit awaits init before loading route modules. Several stores open their
// database during import, so a layout effect would already be too late.
export async function init() {
	if (!profilesEnabled) return;
	try {
		const { readDirectory, validateDestination, inspectOriginal } = await import('$lib/profiles/directory');
		const catalog = await readDirectory() ?? await inspectOriginal();
		if (catalog) await validateDestination(catalog);
		profileSession.catalog = catalog;
		bindStorage(catalog?.active ?? ORIGINAL, catalog?.activation ?? '', catalog?.converted);
	} catch {
		// Parse errors can contain a fragment of the saved connection.
		console.error('Could not open companion data');
		const { mount } = await import('svelte');
		const { default: Recovery } = await import('$lib/profiles/Recovery.svelte');
		mount(Recovery, { target: document.body });
		// Recovery deliberately keeps the normal startup code from running.
		await new Promise<never>(() => {});
	}
}
