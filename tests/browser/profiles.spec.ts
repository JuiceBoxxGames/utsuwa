import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { snap, waitForHydration } from './helpers';

const fixture = readFileSync('tests/desktop/legacy-save.js', 'utf8');

async function install(page: Page, paired = false) {
	await page.context().addInitScript(value => {
		Object.assign(window, { __utsuwaE2eProfiles: value, __utsuwaE2eNoAvatar: true });
	}, paired ? 'pair' : 'solo');
	await page.context().route(/huggingface\.co|cdn-lfs|cdn\.jsdelivr\.net|example\.invalid/, route => route.abort());
	await page.goto('/robots.txt');
	const privateWebKit = page.context().browser()?.browserType().name() === 'webkit';
	const bytes = await page.evaluate('(' + fixture + ')(' + privateWebKit + ')');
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
	expect(b.character[0].systemPrompt).toContain('named {{char}}');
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

test('an unacknowledged character write blocks switching and keeps edited data for retry', async ({ page }) => {
	await install(page);
	await create(page, 'Kichi');
	await ready(page, 'Kichi');
	await page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const { db } = await import(/* @vite-ignore */ path);
		const original = db.characterStates.put;
		db.characterStates.put = async () => { throw new DOMException('Disk full', 'QuotaExceededError'); };
		Object.assign(window, { allowWrites: () => { db.characterStates.put = original; } });
	});
	await page.getByLabel('Character name').fill('Private change');
	const switchBack = page.getByRole('button', { name: 'Switch to Tsuki' });
	await switchBack.click();
	await expect(page.getByText(/Couldn't save your changes/)).toBeVisible();
	await expect(page.getByLabel('Character name')).toHaveValue('Private change');
	expect((await readSave(page)).character[0].name).toBe('Kichi');
	await page.evaluate('window.allowWrites()');
	await switchBack.click();
	await ready(page, 'Tsuki');
	await page.getByRole('button', { name: 'Switch to Kichi' }).click();
	await ready(page, 'Kichi');
	await expect(page.getByLabel('Character name')).toHaveValue('Private change');
});

test('a known missing save opens recovery, never first-run or an empty replacement', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await create(page, 'Bad data');
	await ready(page, 'Bad data');
	await page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const { db } = await import(/* @vite-ignore */ path);
		await db.characterStates.clear();
	});
	await page.reload();
	await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible();
	await page.getByRole('button', { name: 'Open Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
	await page.getByRole('button', { name: 'Switch to Bad data' }).click();
	await expect(page.getByRole('alert')).toContainText("couldn't be opened");
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
});

test('reset requires a name and is limited to the selected companion', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await create(page, 'Clear me', true);
	await ready(page, 'Clear me');
	await page.goto('/app/settings/data');
	await page.getByRole('button', { name: 'Reset Clear me' }).click();
	await page.getByLabel('Profile name').fill('Tsuki');
	await expect(page.getByRole('button', { name: 'Reset Clear me' })).toBeDisabled();
	await page.getByLabel('Profile name').fill('Clear me');
	await page.getByRole('button', { name: 'Reset Clear me' }).click();
	await expect(page.getByRole('button', { name: 'Restore as new companion' })).toHaveCount(2, { timeout: 20000 });
	expect((await readSave(page)).settings).toEqual({});
	expect(await page.evaluate(() => localStorage.getItem('utsuwa-overlay-locked'))).toBe('true');
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
});

test('one bad backup part cannot overwrite an existing profile', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await create(page, 'Nori');
	await ready(page, 'Nori');
	const b = await readSave(page);
	await page.goto('/app/settings/data');
	await waitForHydration(page, false);
	await page.evaluate(async () => {
		const path = '/src/lib/profiles/test-backup-io.ts';
		const { testIO } = await import(/* @vite-ignore */ path);
		const read = testIO.read;
		testIO.read = (id: string, part: number, pending: boolean) => {
			if (part === 1) return new Uint8Array();
			return read(id, part, pending);
		};
	});
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('alert')).toBeVisible();
	expect(await readSave(page)).toEqual(b);
	await page.goto('/app/settings/persona');
	await expect(page.locator('.companion')).toHaveCount(2);
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
});

test('closing the initiating document during creation returns to the last committed companion', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await page.evaluate(async () => {
		const path = '/src/lib/profiles/test-backup-io.ts';
		const { testIO } = await import(/* @vite-ignore */ path);
		testIO.finish = () => {
			document.documentElement.setAttribute('data-snapshot-pending', '');
			return new Promise(() => {});
		};
	});
	await create(page, 'Interrupt');
	await page.locator('[data-snapshot-pending]').waitFor({ state: 'attached', timeout: 15000 });
	await page.reload();
	await ready(page, 'Tsuki');
	await expect(page.locator('.companion')).toHaveCount(1);
	expect(await readSave(page)).toEqual(original);
});

test('an interrupted reset boots into recovery and its verified backup still restores', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await page.goto('/app/settings/data');
	await waitForHydration(page, false);
	await page.evaluate(() => {
		const clear = IDBObjectStore.prototype.clear;
		IDBObjectStore.prototype.clear = function () {
			if (this.name === 'models') throw new DOMException('storage disconnected', 'UnknownError');
			return clear.call(this);
		};
	});
	await page.getByRole('button', { name: 'Reset Tsuki' }).click();
	await page.getByLabel('Profile name').fill('Tsuki');
	await page.getByRole('button', { name: 'Reset Tsuki' }).click();
	await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible({ timeout: 15000 });
	await page.reload();
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 15000 });
	const restored = await readSave(page);
	expect(restored.storage).not.toBe(original.storage);
	expect({ ...restored, storage: original.storage }).toEqual(original);
});

test('damage to one catalog row uses its mirror, damage to both requires an explicit choice', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await create(page, 'Mirror');
	await ready(page, 'Mirror');
	const second = await readSave(page);
	const damage = (key: string) => page.evaluate(async key => {
		await new Promise<void>((resolve, reject) => {
			const request = indexedDB.open('utsuwa.profiles.v1');
			request.onsuccess = () => {
				const db = request.result;
				const tx = db.transaction('records', 'readwrite');
				tx.objectStore('records').put({ wrong: true }, key);
				tx.oncomplete = () => { db.close(); resolve(); };
				tx.onerror = () => reject(tx.error);
			};
			request.onerror = () => reject(request.error);
		});
	}, key);
	await damage('active');
	await page.reload();
	await ready(page, 'Mirror');
	expect(await readSave(page)).toEqual(second);
	await damage('mirror');
	await page.reload();
	await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible();
	await page.getByRole('button', { name: 'Open Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
	await page.getByRole('button', { name: 'Switch to Mirror' }).click();
	await ready(page, 'Mirror');
	expect(await readSave(page)).toEqual(second);
});

test('an unreachable overlay times out without publishing a second companion', async ({ page }) => {
	await install(page, true);
	const original = await readSave(page);
	await create(page, 'Wait for peer');
	await expect(page.getByRole('alert')).toBeVisible({ timeout: 15000 });
	await expect(page.getByLabel('Profile name')).toHaveValue('Wait for peer');
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(page.locator('.companion')).toHaveCount(1);
	expect(await readSave(page)).toEqual(original);
});

test('looks follow their companion in both windows and a backup restores the exact model', async ({ page }) => {
	test.setTimeout(120000);
	await install(page, true);
	const overlay = await page.context().newPage();
	await overlay.goto('/overlay');
	await waitForHydration(overlay, false);

	const looks = (p: Page) => p.evaluate(async () => {
		const path = '/src/lib/stores/wardrobe.svelte.ts';
		const { wardrobeStore } = await import(/* @vite-ignore */ path);
		await wardrobeStore.ready;
		return { id: wardrobeStore.group[0]?.id, active: wardrobeStore.active, count: wardrobeStore.group.length,
			prompt: wardrobeStore.prompt, turns: wardrobeStore.remaining };
	});
	const hash = () => page.evaluate(async () => {
		const storage = '/src/lib/services/storage/looks.ts';
		const names = '/src/lib/db/storage-inventory.ts';
		const { lookFiles } = await import(/* @vite-ignore */ storage);
		const files = lookFiles((await import(/* @vite-ignore */ names)).STORAGE_INVENTORY);
		const [entry] = (await files.metadata()).looks;
		const file = await files.read(entry.id);
		return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())));
	});

	await page.getByRole('button', { name: 'Add look' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.locator('input[type=file]').setInputFiles('static/models/Victoria_Rubin.vrm');
	await dialog.getByLabel('Look name').fill('Formal');
	await dialog.getByLabel('Description').fill('Private to Tsuki');
	await dialog.getByRole('switch').click();
	await dialog.getByRole('button', { name: 'Save look' }).click();
	await expect(dialog).toHaveCount(0, { timeout: 20000 });
	const id = (await looks(page)).id;
	const original = await hash();
	await page.getByRole('button', { name: 'Wear Formal' }).click();
	await expect.poll(async () => (await looks(overlay)).active).toBe(id);
	expect(await looks(overlay)).toEqual(await looks(page));
	await create(page, 'Nori');
	await ready(page, 'Nori');
	await expect(overlay.getByRole('button', { name: 'Switch companion, currently Nori' })).toBeVisible();
	for (const view of [overlay, page]) {
		const state = await looks(view);
		expect(state.count).toBe(0);
		expect(state.prompt).toBeUndefined();
		expect(state.active).toBe('base');
	}
	await page.goto('/app/settings/data');
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 30000 });
	expect(await hash()).toEqual(original);
	expect(await looks(page)).toMatchObject({ id, count: 1, active: 'base' });
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Switch to Tsuki', exact: true }).click();
	await ready(page, 'Tsuki');
	expect(await hash()).toEqual(original);
});

test('long labels stay usable with a keyboard, in dark mode and on a small overlay', async ({ page }) => {
	test.setTimeout(90000);
	await install(page);
	const name = '星'.repeat(60);
	if (process.env.VISUAL_REVIEW) {
		await page.evaluate(async () => {
			const galleryPath = '/src/lib/stores/vrm-gallery.svelte.ts';
			const helperPath = '/src/lib/utils/vrm-thumbnail.ts';
			const { vrmGalleryStore: gallery } = await import(/* @vite-ignore */ galleryPath);
			const { generateVrmThumbnail } = await import(/* @vite-ignore */ helperPath);
			for (const model of gallery.models) await gallery.setModelPreview(model.id, await generateVrmThumbnail(model.url));
		});
	}
	await snap(page, 'companions.png');
	const addButton = page.getByRole('button', { name: 'Add companion' });
	await addButton.focus();
	await page.keyboard.press('Enter');
	const dialog = page.getByRole('dialog', { name: 'New companion' });
	await dialog.getByLabel('Profile name').fill('Tsuki');
	await snap(page, 'new.png');
	await dialog.getByRole('button', { name: 'Create and switch' }).click();
	await expect(dialog.getByRole('alert')).toBeVisible();
	await dialog.getByLabel('Profile name').fill(name);
	await dialog.getByRole('radio', { name: 'Use a saved provider' }).check();
	await expect(dialog).not.toContainText('fixture-only');
	await expect(dialog).not.toContainText('never-share');
	await expect(dialog).toContainText('example.invalid');
	await snap(page, 'reuse.png');
	await page.keyboard.press('Escape');
	await expect(addButton).toBeFocused();
	await create(page, name);
	await ready(page, name);
	await page.evaluate(async () => {
		const path = '/src/lib/utils/color-mode.ts';
		(await import(/* @vite-ignore */ path)).setColorMode('dark');
	});
	await page.evaluate(async () => {
		await Promise.allSettled(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished));
	});
	await snap(page, 'long-label.png', { animations: 'disabled', scale: 'css' });
	for (const route of ['/app', '/overlay']) {
		if (route === '/overlay') await page.setViewportSize({ width: 320, height: 410 });
		await page.goto(route);
		await waitForHydration(page, false);
		const picker = page.getByRole('button', { name: 'Switch companion, currently ' + name });
		if (route === '/app') {
			expect(await picker.evaluate(el => {
				const rect = el.getBoundingClientRect();
				const other = document.querySelector('.top-left-buttons')!.getBoundingClientRect();
				return rect.left >= other.right || rect.top >= other.bottom;
			})).toBe(true);
		}
		await picker.click();
		const popover = page.locator('.profile-menu');
		await expect(popover).toBeVisible();
		await snap(page, route === '/app' ? 'quick-switch.png' : 'overlay-switch.png', { scale: 'css', animations: 'disabled' });
		await expect.poll(() => popover.evaluate(menu => {
			const rect = menu.getBoundingClientRect();
			return rect.x >= 0 && rect.right <= innerWidth && rect.y >= 0 && rect.bottom <= innerHeight;
		})).toBe(true);
		await page.keyboard.press('Escape');
		await expect(picker).toBeFocused();
	}
});

async function portableSave(page: Page) {
	await page.goto('/app/settings/data');
	await waitForHydration(page, false);
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'Download Save File' }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/^utsuwa-save-[\dZT-]+-[a-f\d]+\.json$/);
	const json = readFileSync(await download.path(), 'utf8');
	for (const secret of ['fixture-only', 'never-share', 'Private MCP', 'private-key', 'Original reminder', 'custom-fixture']) {
		expect(json).not.toContain(secret);
	}
	return JSON.parse(json);
}

async function openImport(page: Page, value: unknown) {
	await page.getByLabel('Import save file').setInputFiles({
		name: 'import.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value))
	});
}

test('JSON export and default import keep credentials out and restore dates and linked sessions in a fresh companion', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	const value = await portableSave(page);
	expect(value.data.character.name).toBe('Tsuki');
	expect(value.data.facts[0].embedding).toBeUndefined();
	await openImport(page, { ...value, version: '9.0' });
	await expect(page.getByText('Invalid save file format')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
	await openImport(page, value);
	await expect(page.locator('input[value="new"]')).toBeChecked();
	await page.getByRole('button', { name: 'Import', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki 2' })).toBeVisible({ timeout: 25000 });
	const imported = await readSave(page);
	expect(imported.storage).not.toEqual(original.storage);
	expect(imported.character[0].name).toEqual('Tsuki');
	expect(imported.settings).toEqual({});
	expect(imported.mcp).toBeNull();
	expect(imported.model).toBeNull();
	expect(imported.reminders).toEqual([]);
	expect(imported.assets.vrm['model-blob-custom-fixture']).toBeUndefined();
	expect(imported.facts[0].content).toBe(original.facts[0].content);
	expect(imported.turns[0].sessionId).toBe(imported.sessions[0].id);
	expect(imported.turns[0].sessionId).not.toBe(original.sessions[0].id);
	expect(await page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const { db } = await import(/* @vite-ignore */ path);
		return (await db.sessions.toArray())[0].startedAt instanceof Date &&
			(await db.conversationTurns.toArray())[0].createdAt instanceof Date;
	})).toBe(true);
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Switch to Tsuki', exact: true }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
});

test('a named merge keeps the persona, replace drops old reminders and the verified backup can reverse both', async ({ page }) => {
	test.setTimeout(90_000);
	await install(page);
	const original = await readSave(page);
	const value = await portableSave(page);
	value.data.character.name = 'Imported';
	value.data.facts[0].content = 'New fact';
	for (const [index, mode] of ['merge', 'replace'].entries()) {
		await openImport(page, value);
		await page.locator('input[value="' + mode + '"]').check();
		const submit = page.getByRole('button', { name: 'Import', exact: true });
		await page.locator('.target-name input').fill('Imported');
		await expect(submit).toBeDisabled();
		await page.locator('.target-name input').fill('Tsuki');
		await submit.click();
		await expect(page.getByRole('button', { name: 'Restore as new companion' })).toHaveCount(index + 1, { timeout: 30000 });
		const changed = await readSave(page);
		expect(changed.storage).toEqual(original.storage);
		expect(changed.settings).toEqual(original.settings);
		expect(changed.mcp).toEqual(original.mcp);
		expect(changed.assets).toEqual(original.assets);
		expect(changed.turns).toHaveLength(1);
		expect(changed.sessions).toHaveLength(1);
		expect(changed.turns[0].sessionId).toBe(changed.sessions[0].id);
		if (mode === 'merge') {
			expect(changed.character[0].name).toBe('Tsuki');
			expect(changed.reminders).toEqual(original.reminders);
			expect(changed.facts).toHaveLength(2);
		} else {
			expect(changed.character[0].name).toBe('Imported');
			expect(changed.reminders).toEqual([]);
			expect(changed.facts).toHaveLength(1);
		}
	}
	await page.getByRole('button', { name: 'Restore as new companion' }).last().click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 25000 });
	const restored = await readSave(page);
	expect({ ...restored, storage: original.storage }).toEqual(original);
});
