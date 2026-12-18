import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { waitForHydration } from './helpers';

const fixture = readFileSync('tests/desktop/legacy-save.js', 'utf8');

export async function seed(page: Page, paired = false, schema = 6) {
	await page.context().addInitScript(value => {
		Object.assign(window, { __utsuwaE2eProfiles: value, __utsuwaE2eNoAvatar: true });
	}, paired ? 'pair' : 'solo');
	await page.context().route(/huggingface\.co|cdn-lfs|cdn\.jsdelivr\.net|example\.invalid/, route => route.abort());
	await page.goto('/robots.txt');
	const privateWebKit = page.context().browser()?.browserType().name() === 'webkit';
	return page.evaluate('(' + fixture + ')(' + privateWebKit + ', "Tsuki", ' + schema + ')');
}

export async function install(page: Page, paired = false, schema = 6) {
	const bytes = await seed(page, paired, schema);
	await page.goto('/app/settings/persona');
	await waitForHydration(page, false);
	await expect(page.getByRole('button', { name: 'Add companion' })).toBeVisible();
	return bytes;
}

export async function readSave(page: Page) {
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
							if (value?.__local_forage_encoded_blob) {
								value = await (await fetch('data:application/octet-stream;base64,' + value.data)).blob();
							}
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

export async function create(page: Page, name: string, reuse: boolean | null = false) {
	await page.getByRole('button', { name: 'Add companion' }).click();
	const dialog = page.getByRole('dialog', { name: 'New companion' });
	const nameField = dialog.getByLabel('Profile name');
	await expect(nameField).toBeFocused();
	await nameField.fill(name);
	await expect(nameField).toHaveValue(name);
	await dialog.getByRole('button', { name: 'Yuki', exact: true }).click();
	if (reuse === null) {
		await expect(dialog.getByRole('radio', { name: 'Use a saved provider' })).toHaveCount(0);
		await expect(dialog.getByText('You can set up chat and voice later in Settings.')).toBeVisible();
	} else await expect(dialog.getByRole('radio', { name: 'Start fresh' })).toBeChecked();
	if (reuse) await dialog.getByRole('radio', { name: 'Use a saved provider' }).check();
	await dialog.getByRole('button', { name: 'Create and switch' }).click();
}

export async function ready(page: Page, name: string) {
	await expect(page.locator('.companion').filter({ has: page.locator('.active') }).locator('bdi'))
		.toHaveText(name, { timeout: 25000 });
	await waitForHydration(page, false);
}

export async function configureChat(page: Page, key: string, model: string) {
	await page.evaluate(async ({ key, model }) => {
		const modulesPath = '/src/lib/stores/modules.svelte.ts';
		const settingsPath = '/src/lib/stores/settings.svelte.ts';
		const { modulesStore } = await import(/* @vite-ignore */ modulesPath);
		const { settingsStore } = await import(/* @vite-ignore */ settingsPath);
		settingsStore.markProviderAdded('openai');
		settingsStore.setProviderConfig('openai', { apiKey: key, baseUrl: '', modelId: model });
		await modulesStore.setModuleSettings('consciousness', { activeProvider: 'openai', activeModel: model });
		await modulesStore.setModuleEnabled('consciousness', true);
		const eventsPath = '/src/lib/engine/events.ts';
		const dataPath = '/src/lib/data/events/index.ts';
		const { eventsApi } = await import(/* @vite-ignore */ eventsPath);
		const { allEvents } = await import(/* @vite-ignore */ dataPath);
		await eventsApi.recordCompletedEvent(allEvents.find((e: { id: string }) => e.id === 'first_conversation'));
	}, { key, model });
}

export async function send(page: Page, text: string) {
	const input = page.getByRole('textbox', { name: 'Message', exact: true });
	await input.fill(text);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(input).not.toHaveAttribute('readonly', '', { timeout: 15000 });
	await expect.poll(async () => {
		return page.evaluate(async text => {
			const path = '/src/lib/db/index.ts';
			const { db } = await import(/* @vite-ignore */ path);
			const [reply, user] = await db.conversationTurns.orderBy(':id').reverse().limit(2).toArray();
			return user?.content === text ? reply?.role : undefined;
		}, text);
	}, { timeout: 15000 }).toBe('assistant');
}
