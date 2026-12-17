import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { waitForHydration } from './helpers';

const fixture = readFileSync('tests/desktop/legacy-save.js', 'utf8');

async function install(page: Page, paired = false) {
	await page.context().addInitScript(value => {
		Object.assign(window, { __utsuwaE2eProfiles: value, __utsuwaE2eNoAvatar: true });
	}, paired ? 'pair' : 'solo');
	await page.context().route(/huggingface\.co|cdn-lfs|cdn\.jsdelivr\.net|example\.invalid/, route => route.abort());
	await page.goto('/robots.txt');
	const bytes = await page.evaluate('(' + fixture + ')()');
	await page.goto('/app/settings/persona');
	await waitForHydration(page, false);
	await expect(page.getByRole('button', { name: 'Add companion' })).toBeVisible();
	return bytes;
}

async function readSave(page: Page) {
	return page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const { db } = await import(/* @vite-ignore */ path);
		const inventory = '/src/lib/db/storage-inventory.ts';
		const { STORAGE_INVENTORY: names } = await import(/* @vite-ignore */ inventory);
		const assets: Record<string, Record<string, unknown>> = {};
		for (const [type, opts] of Object.entries(names.localforage) as [string, { name: string; storeName: string }][]) {
			assets[type] = await new Promise((resolve, reject) => {
				const open = indexedDB.open(opts.name);
				open.onsuccess = async () => {
					const storage = open.result;
					if (!storage.objectStoreNames.contains(opts.storeName)) { storage.close(); resolve({}); return; }
					const store = storage.transaction(opts.storeName).objectStore(opts.storeName);
					const keys = store.getAllKeys();
					const values = store.getAll();
					values.onsuccess = async () => {
						storage.close();
						const rows = await Promise.all(values.result.map(async (value, i) => {
							if (value instanceof Blob) value = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await value.arrayBuffer())));
							return [keys.result[i], value];
						}));
						resolve(Object.fromEntries(rows));
					};
					values.onerror = () => reject(values.error);
				};
				open.onerror = () => reject(open.error);
			});
		}
		const settings = JSON.parse(localStorage.getItem(names.localStorage.settings) || '{}');
		return JSON.parse(JSON.stringify({
			storage: db.name, character: await db.characterStates.toArray(), facts: await db.facts.toArray(),
			turns: await db.conversationTurns.toArray(), sessions: await db.sessions.toArray(),
			events: await db.completedEvents.toArray(), reminders: await db.reminders.toArray(),
			assets, settings, mcp: localStorage.getItem(names.localStorage.mcp),
			model: localStorage.getItem(names.localStorageModulePrefix + 'consciousness')
		}));
	});
}

test('released saves open in place and retain their files, ids, settings and memories', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	expect(original.storage).toEqual('utsuwa-db');
	expect(original.character[0]).toMatchObject({ id: 13, totalInteractions: 1234, name: 'Tsuki' });
	expect(original.reminders[0].sessionId).toEqual(original.sessions[0].id);
	expect(original.assets.vrm['model-blob-custom-fixture']).toHaveLength(32);
	expect(original.assets.vrm['active-model-id']).toBe('custom-fixture');
	expect(original.settings.providerConfigs.openai.apiKey).toEqual('fixture-only');
	await page.reload();
	await waitForHydration(page, false);
	expect(await readSave(page)).toEqual(original);
});

async function create(page: Page, name: string, reuse = false) {
	await page.getByRole('button', { name: 'Add companion' }).click();
	const dialog = page.getByRole('dialog', { name: 'New companion' });
	await dialog.getByLabel('Profile name').fill(name);
	await dialog.getByRole('button', { name: 'Yuki', exact: true }).click();
	await expect(dialog.getByRole('radio', { name: 'Start fresh' })).toBeChecked();
	if (reuse) await dialog.getByRole('radio', { name: 'Use a saved provider' }).check();
	await dialog.getByRole('button', { name: 'Create and switch' }).click();
}

async function ready(page: Page, name: string) {
	await expect(page.locator('.companion').filter({ has: page.locator('.active') }).locator('bdi'))
		.toHaveText(name, { timeout: 25000 });
	await waitForHydration(page, false);
}

test('fresh setup, cancellation and switching preserve A while B is independent', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await page.getByRole('button', { name: 'Add companion' }).click();
	await page.getByLabel('Profile name').fill('Discard me');
	await page.getByRole('button', { name: 'Cancel' }).click();
	expect(await readSave(page)).toEqual(before);
	await create(page, 'Snow');
	await ready(page, 'Snow');
	const b = await readSave(page);
	expect(b.storage).not.toEqual(before.storage);
	expect(b.character[0]).toMatchObject({ name: 'Snow', appMode: 'companion', totalInteractions: 0, affection: 0 });
	expect(b.settings).toEqual({});
	expect(b.assets.vrm['active-model-id']).toBe('default-vita');
	expect(b.assets.vrm['model-list']).toBeUndefined();
	expect(b.facts).toEqual([]);
	expect(b.turns).toEqual([]);
	expect(b.reminders).toEqual([]);
	expect(b.sessions).toEqual([]);
	expect(b.events).toEqual([]);
	expect(b.mcp).toBeNull();
	expect(b.model).toBeNull();
	await page.getByLabel('Character name').fill('Snow B');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
	await page.getByRole('button', { name: 'Switch to Snow' }).click();
	await ready(page, 'Snow');
	expect((await readSave(page)).character[0].name).toBe('Snow B');
});

test('a reused connection copies only the selected endpoint and key', async ({ page }) => {
	await install(page);
	await create(page, 'Sora', true);
	await ready(page, 'Sora');
	const b = await readSave(page);
	expect(b.settings).toEqual({
		providerConfigs: { openai: { apiKey: 'fixture-only', baseUrl: 'https://example.invalid/v1' } },
		addedProviders: { openai: true }
	});
	expect(b.mcp).toBeNull();
	expect(b.model).toBeNull();
});

test('a busy peer blocks activation, both windows change together and drafts stay with their author', async ({ page }) => {
	test.setTimeout(90_000);
	await install(page, true);
	const overlay = await page.context().newPage();
	await overlay.goto('/overlay');
	await waitForHydration(overlay, false);
	const busy = (value: boolean) => overlay.evaluate(async loading => {
		const store = '/src/lib/stores/chat.svelte.ts';
		(await import(/* @vite-ignore */ store)).chatStore.setLoading(loading);
	}, value);
	await busy(true);
	await create(page, 'Nori');
	await expect(page.getByRole('alert')).toContainText('Finish the current reply');
	await expect(page.getByLabel('Profile name')).toHaveValue('Nori');
	expect((await readSave(overlay)).character[0].name).toBe('Tsuki');
	await busy(false);
	await page.getByRole('button', { name: 'Create and switch' }).click();
	await ready(page, 'Nori');
	const picker = (name: string) => overlay.getByRole('button', { name: 'Switch companion, currently ' + name });
	await expect(picker('Nori')).toBeVisible({ timeout: 15000 });
	expect((await readSave(overlay)).storage).toEqual((await readSave(page)).storage);
	await page.goto('/app');
	await waitForHydration(page, false);
	const input = page.getByRole('textbox', { name: 'Message', exact: true });
	await input.fill('A private draft for Nori');
	await picker('Nori').click();
	await overlay.getByRole('button', { name: 'Tsuki', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Switch companion, currently Tsuki' })).toBeVisible({ timeout: 15000 });
	await expect(input).toHaveValue('');
	await expect(picker('Tsuki')).toBeVisible();
	await page.getByRole('button', { name: 'Switch companion, currently Tsuki' }).click();
	await page.getByRole('button', { name: 'Nori', exact: true }).click();
	await expect(picker('Nori')).toBeVisible({ timeout: 15000 });
	await expect(input).toHaveValue('A private draft for Nori');
});

test('recovery restores all data and files under a new id without changing the original', async ({ page }) => {
	test.setTimeout(90_000);
	await install(page);
	const original = await readSave(page);
	await create(page, 'Nori');
	await ready(page, 'Nori');
	await page.goto('/app/settings/data');
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 25000 });
	const restored = await readSave(page);
	expect(restored.storage).not.toEqual(original.storage);
	expect({ ...restored, storage: original.storage }).toEqual(original);
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Switch to Tsuki', exact: true }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
});

test('a failing backup leaves the original usable, preserves setup and allows retry', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await page.evaluate(async () => {
		const path = '/src/lib/profiles/test-backup-io.ts';
		const { testIO } = await import(/* @vite-ignore */ path);
		const original = testIO.write;
		testIO.write = async () => {
			testIO.write = original;
			throw new DOMException('disk full', 'QuotaExceededError');
		};
	});
	await create(page, 'Retry me');
	await expect(page.getByRole('alert')).toContainText("Couldn't verify the backup");
	expect(await readSave(page)).toEqual(before);
	await expect(page.getByLabel('Profile name')).toHaveValue('Retry me');
	await page.getByRole('button', { name: 'Create and switch' }).click();
	await ready(page, 'Retry me');
});

test('rename, archive and restore never change profile ownership', async ({ page }) => {
	await install(page);
	await create(page, 'New one');
	await ready(page, 'New one');
	const id = (await readSave(page)).storage;
	await page.getByRole('button', { name: 'Manage New one' }).click();
	await page.getByLabel('Profile name').fill('雪');
	await page.getByRole('button', { name: 'Rename profile' }).click();
	await ready(page, '雪');
	await expect(page.getByLabel('Character name')).toHaveValue('New one');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	await page.getByRole('button', { name: 'Manage 雪' }).click();
	await page.getByRole('button', { name: 'Archive' }).click();
	await page.getByText('Archived companions', { exact: false }).click();
	await expect(page.getByRole('button', { name: 'Switch to 雪' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Restore', exact: true }).click();
	await page.getByRole('button', { name: 'Switch to 雪' }).click();
	await ready(page, '雪');
	expect((await readSave(page)).storage).toBe(id);
});
