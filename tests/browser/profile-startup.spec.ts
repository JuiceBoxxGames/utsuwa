import { expect, test } from '@playwright/test';
import { configureChat, create, install, readSave, ready } from './profile-helpers';

test('an early module import cannot read or overwrite the original companion settings', async ({ page }) => {
	await install(page);
	const initial = await readSave(page);
	await create(page, 'Autumn');
	await ready(page, 'Autumn');
	await configureChat(page, 'autumn-key', 'autumn-model');
	const saved = await readSave(page);
	expect(JSON.parse(saved.model).enabled).toBe(true);

	// Hold the directory read while another part of the app imports the module store.
	let unblock!: () => void;
	let started!: () => void;
	const pending = new Promise<void>(resolve => { unblock = resolve; });
	const intercepted = new Promise<void>(resolve => { started = resolve; });
	await page.route(/\/src\/lib\/profiles\/directory\.ts(\?|$)/, async route => {
		started();
		await pending;
		await route.continue();
	});
	await page.reload({ waitUntil: 'commit' });
	try {
		await intercepted;
		const guarded = await page.evaluate(async () => {
			const path = '/src/lib/stores/modules.svelte.ts';
			await import(/* @vite-ignore */ path);
			const storage = '/src/lib/db/storage-inventory.ts';
			const { STORAGE_INVENTORY } = await import(/* @vite-ignore */ storage);
			try { return STORAGE_INVENTORY.indexedDb; }
			catch { return 'blocked'; }
		});
		expect(guarded).toBe('blocked');
	} finally { unblock(); }
	await ready(page, 'Autumn');
	const chat = await page.evaluate(async () => {
		const path = '/src/lib/stores/modules.svelte.ts';
		const { modulesStore: modules } = await import(/* @vite-ignore */ path);
		const enabled = modules.isModuleEnabled('consciousness');
		const model = modules.getModuleSettings('consciousness').activeModel;
		await modules.setModuleEnabled('consciousness', false);
		return { enabled, model };
	});
	expect(chat).toEqual({ enabled: true, model: 'autumn-model' });
	expect(JSON.parse((await readSave(page)).model).enabled).toBe(false);
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(initial);
});

for (const paired of [false, true]) {
	test('a WebView without BroadcastChannel ' + (paired ? 'requires the overlay to close' : 'supports a single window'), async ({ page }) => {
		await page.addInitScript(() => Object.defineProperty(window, 'BroadcastChannel', { value: undefined }));
		await install(page, paired);
		const original = await readSave(page);
		await create(page, 'Haru');
		if (paired) {
			await expect(page.getByText("The other window didn't respond. Reopen it and try again.")).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(page.getByRole('button', { name: 'Switch to Haru' })).toHaveCount(0);
		} else {
			await ready(page, 'Haru');
			await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
		}
		await ready(page, 'Tsuki');
		expect(await readSave(page)).toEqual(original);
	});
}
