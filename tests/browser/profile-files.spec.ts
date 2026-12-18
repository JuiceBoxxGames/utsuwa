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
