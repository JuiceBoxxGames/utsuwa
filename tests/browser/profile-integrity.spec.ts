import { test, expect } from '@playwright/test';
import { install, readSave, ready } from './profile-helpers';
import { waitForHydration } from './helpers';

test('a short read of an existing original cannot turn it into a fresh install', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await page.addInitScript(() => {
		if (sessionStorage.getItem('missed-original')) return;
		const read = IDBObjectStore.prototype.getAll;
		IDBObjectStore.prototype.getAll = function (...args) {
			if (this.transaction.db.name === 'utsuwa-db' && this.name === 'characterStates') {
				sessionStorage.setItem('missed-original', 'yes');
				return read.call(this, -1, 1);
			}
			return read.apply(this, args);
		};
	});
	await page.reload();
	await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible();
	await expect(page.locator('#character-name, .companions')).toHaveCount(0);
	await page.getByRole('button', { name: 'Try again' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
});

for (const missing of ['chats', 'photos', 'settings', 'a published part'] as const) {
	test('reset stops when the backup silently misses ' + missing, async ({ page }) => {
		await install(page);
		const original = await readSave(page);
		await page.goto('/app/settings/data');
		await waitForHydration(page, false);
		const reset = page.getByRole('button', { name: 'Reset Tsuki' });
		await reset.click();
		await page.getByLabel('Profile name').fill('Tsuki');

		// Return an incomplete result without throwing. The saved records are
		// still there, so verifying only the bytes the writer received would pass.
		await page.evaluate(async missing => {
			if (missing === 'chats') {
				const read = IDBObjectStore.prototype.getAll;
				IDBObjectStore.prototype.getAll = function (...args) {
					if (this.transaction.db.name === 'utsuwa-db' && this.name === 'conversationTurns') {
						IDBObjectStore.prototype.getAll = read;
						return read.call(this, -1, 1);
					}
					return read.apply(this, args);
				};
			} else if (missing === 'photos') {
				const open = IDBObjectStore.prototype.openKeyCursor;
				IDBObjectStore.prototype.openKeyCursor = function (...args) {
					if (this.transaction.db.name === 'utsuwa-keepsakes' && this.name === 'images') {
						IDBObjectStore.prototype.openKeyCursor = open;
						return open.call(this, 'keepsake-index');
					}
					return open.apply(this, args);
				};
			} else if (missing === 'settings') {
				const get = Storage.prototype.getItem;
				Storage.prototype.getItem = function (key) {
					if (key === 'utsuwa-mcp-v1') {
						Storage.prototype.getItem = get;
						return null;
					}
					return get.call(this, key);
				};
			} else {
				const path = '/src/lib/profiles/test-backup-io.ts';
				const { testIO } = await import(/* @vite-ignore */ path);
				const read = testIO.read;
				testIO.read = (id: string, part: number, pending: boolean) =>
					!pending && part === 1 ? new Uint8Array() : read(id, part, pending);
			}
		}, missing);

		await reset.click();
		await expect(page.getByRole('alert')).toContainText("Couldn't verify the backup", { timeout: 15000 });
		await expect(page.getByRole('button', { name: 'Restore as new companion' })).toHaveCount(0);
		await page.reload();
		await expect(page.getByRole('button', { name: 'Back up Tsuki' })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Restore as new companion' })).toHaveCount(0);
		expect(await readSave(page)).toEqual(original);
	});
}

test('a later empty read or changed row ID cannot replace the companion verified at startup', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	const result = await page.evaluate(async () => {
		const path = '/src/lib/services/storage/character.ts';
		const { getCharacterState, saveCharacterState } = await import(/* @vite-ignore */ path);
		const character = await getCharacterState();
		const read = IDBObjectStore.prototype.getAll;
		let missing = true;
		IDBObjectStore.prototype.getAll = function (...args) {
			if (this.transaction.db.name !== 'utsuwa-db' || this.name !== 'characterStates') {
				return read.apply(this, args);
			}
			if (missing) return read.call(this, -1, 1);
			const request = read.apply(this, args);
			request.addEventListener('success', () => { request.result[0].id = 777; });
			return request;
		};
		try {
			const empty = await getCharacterState().then(() => 'loaded', () => 'blocked');
			missing = false;
			const write = await saveCharacterState({ ...character, name: 'Stale edit' }).then(() => 'saved', () => 'blocked');
			return { empty, write };
		} finally { IDBObjectStore.prototype.getAll = read; }
	});
	expect(result).toEqual({ empty: 'blocked', write: 'blocked' });
	expect(await readSave(page)).toEqual(before);
});
