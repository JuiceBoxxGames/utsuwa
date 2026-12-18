import { expect, test } from '@playwright/test';
import { create, install, readSave, ready } from './profile-helpers';

test('a failed background replacement keeps the prior image and does not affect a different companion', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await create(page, 'Forest');
	await ready(page, 'Forest');
	const upload = (fail?: 'file' | 'selection') => page.evaluate(async fail => {
		const settings = '/src/lib/stores/display.svelte.ts';
		const inventory = '/src/lib/db/storage-inventory.ts';
		const { displayStore } = await import(/* @vite-ignore */ settings);
		const { STORAGE_INVENTORY } = await import(/* @vite-ignore */ inventory);
		const name = STORAGE_INVENTORY.localforage.backgrounds.name;
		const image = await (await fetch('/favicon-light.png')).blob();
		const file = new File([image], 'scene.png', { type: 'image/png' });
		const put = IDBObjectStore.prototype.put;
		const set = Storage.prototype.setItem;
		if (fail === 'selection') {
			Storage.prototype.setItem = function (key, value) {
				if (key === STORAGE_INVENTORY.localStorage.display) throw new DOMException('No space', 'QuotaExceededError');
				return set.call(this, key, value);
			};
		}
		if (fail === 'file') {
			IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
				if (this.transaction.db.name === name) throw new DOMException('No space', 'QuotaExceededError');
				return put.call(this, value, key);
			};
		}
		try {
			await displayStore.setCustomBackgroundImage(file);
			return 'ok';
		} catch (error) {
			if (!fail) throw error;
			return 'failed';
		} finally {
			IDBObjectStore.prototype.put = put;
			Storage.prototype.setItem = set;
		}
	}, fail);
	expect(await upload()).toBe('ok');
	const original = (await readSave(page)).assets.backgrounds;
	expect(Object.keys(original)).toHaveLength(1);
	for (const fault of ['file', 'selection'] as const) {
		expect(await upload(fault)).toBe('failed');
		expect((await readSave(page)).assets.backgrounds).toEqual(original);
	}
	await page.reload();
	await ready(page, 'Forest');
	const selected = await page.evaluate(async () => {
		const settings = '/src/lib/stores/display.svelte.ts';
		const { displayStore } = await import(/* @vite-ignore */ settings);
		return displayStore.sceneBackground;
	});
	expect(selected).toEqual({ type: 'image', value: Object.keys(original)[0].slice(3) });
	expect(await upload()).toBe('ok');
	const updated = (await readSave(page)).assets.backgrounds;
	expect(Object.keys(updated)).toHaveLength(1);
	expect(Object.keys(updated)).not.toEqual(Object.keys(original));
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
});

test('a temporarily missing custom avatar leaves the model list and selection intact', async ({ page }) => {
	await install(page);
	const initial = (await readSave(page)).assets.vrm;
	const moveFile = async (hide: boolean) => page.evaluate(async hide => {
		const key = 'model-blob-custom-fixture';
		const hidden = 'hidden-for-test';
		return new Promise<void>((resolve, reject) => {
			const request = indexedDB.open('utsuwa-vrm');
			request.onsuccess = () => {
				const transaction = request.result.transaction('models', 'readwrite');
				const store = transaction.objectStore('models');
				const from = hide ? key : hidden;
				const read = store.get(from);
				read.onsuccess = () => {
					store.put(read.result, hide ? hidden : key);
					store.delete(from);
				};
				transaction.oncomplete = () => { request.result.close(); resolve(); };
				transaction.onabort = () => reject(transaction.error);
			};
			request.onerror = () => reject(request.error);
		});
	}, hide);

	await moveFile(true);
	await page.reload();
	await ready(page, 'Tsuki');
	await expect(page.getByText("Couldn't read a saved avatar. The original selection is still saved.")).toBeVisible();
	const missing = (await readSave(page)).assets.vrm;
	expect(missing['model-list']).toEqual(initial['model-list']);
	expect(missing['active-model-id']).toBe('custom-fixture');
	await moveFile(false);
	await page.reload();
	await ready(page, 'Tsuki');
	await expect(page.locator('.model-card.active')).toContainText('My own VRM');
	expect((await readSave(page)).assets.vrm).toEqual(initial);
});

test('editing an animation keeps temporarily missing clips and retries a failed write before switching', async ({ page }) => {
	await install(page);
	const missing = { id: 'travel', name: 'Travel', description: 'Across the hills', llmEnabled: true };
	const present = { id: 'fixture', name: 'At home', description: 'Home again', llmEnabled: false };
	await page.evaluate(({ missing, present }) => {
		localStorage.setItem('utsuwa-animations', JSON.stringify({
			custom: [missing, present], base: { idlePool: ['travel'], thinkingId: 'fixture' }
		}));
	}, { missing, present });
	await page.goto('/app/settings/animations');
	await expect(page.getByRole('alert')).toContainText("Couldn't open Travel");
	await expect(page.getByRole('textbox', { name: 'Animation name', exact: true })).toHaveCount(1);
	await page.goto('/app/settings/persona');
	await ready(page, 'Tsuki');
	await page.evaluate(async () => {
		const path = '/src/lib/stores/animation-library.svelte.ts';
		const { animationLibraryStore: store } = await import(/* @vite-ignore */ path);
		await store.ready;
		store.update('fixture', { name: 'Dinner' });
	});
	const metadata = () => page.evaluate(() => JSON.parse(localStorage.getItem('utsuwa-animations')!));
	expect((await metadata()).custom).toEqual([missing, { ...present, name: 'Dinner' }]);
	await create(page, 'Mountain');
	await ready(page, 'Mountain');
	expect((await readSave(page)).assets.animations).toEqual({});
	await page.evaluate(async () => {
		const path = '/src/lib/stores/animation-library.svelte.ts';
		const { animationLibraryStore: store } = await import(/* @vite-ignore */ path);
		await store.ready;
		const write = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (key.endsWith('.utsuwa-animations')) throw new DOMException('No space', 'QuotaExceededError');
			write.call(this, key, value);
		};
		Object.assign(window, { allowSettings: () => { Storage.prototype.setItem = write; } });
		store.setIdlePool(['idle_3']);
	});
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await expect(page.getByText(/Couldn't save your changes/)).toBeVisible();
	await page.evaluate('window.allowSettings()');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect((await metadata()).custom).toEqual([missing, { ...present, name: 'Dinner' }]);
	expect((await metadata()).base).toEqual({ idlePool: ['travel'], thinkingId: 'fixture' });
	await page.getByRole('button', { name: 'Switch to Mountain' }).click();
	await ready(page, 'Mountain');
	expect(await page.evaluate(async () => {
		const path = '/src/lib/stores/animation-library.svelte.ts';
		const { animationLibraryStore: store } = await import(/* @vite-ignore */ path);
		await store.ready;
		return store.base.idlePool;
	})).toEqual(['idle_3']);
});

test('an interrupted animation deletion keeps the original file and listing', async ({ page }) => {
	await install(page);
	const before = (await readSave(page)).assets.animations;
	await page.evaluate(() => {
		localStorage.setItem('utsuwa-animations', JSON.stringify({
			custom: [{ id: 'fixture', name: 'Morning', description: '', llmEnabled: false }]
		}));
	});
	await page.goto('/app/settings/animations');
	const name = page.getByRole('textbox', { name: 'Animation name', exact: true });
	await expect(name).toHaveValue('Morning');
	await page.evaluate(() => {
		const remove = IDBObjectStore.prototype.delete;
		IDBObjectStore.prototype.delete = function (key) {
			if (this.transaction.db.name === 'utsuwa-animations') throw new DOMException('Busy', 'AbortError');
			return remove.call(this, key);
		};
	});
	page.once('dialog', dialog => dialog.accept());
	await page.locator('.anim-row').filter({ has: name }).getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByRole('alert')).toHaveText("Couldn't delete this animation. Try again.");
	await page.reload();
	await expect(name).toHaveValue('Morning');
	expect((await readSave(page)).assets.animations).toEqual(before);
});
