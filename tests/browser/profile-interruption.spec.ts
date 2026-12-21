import { test, expect, type Page } from '@playwright/test';
import { install, create, ready, readSave } from './profile-helpers';
import { waitForHydration } from './helpers';

async function loseDirectory(page: Page) {
	await page.goto('/robots.txt');
	await page.evaluate(() => new Promise<void>((resolve, reject) => {
		const clear = indexedDB.deleteDatabase('utsuwa.profiles.v1');
		clear.onerror = () => reject(clear.error);
		clear.onsuccess = () => resolve();
	}));
}

async function interruptRestore(page: Page) {
	await page.goto('/app/settings/data');
	await waitForHydration(page, false);
	await expect(page.getByRole('button', { name: 'Restore as new companion' })).toBeVisible();
	await page.evaluate(async () => {
		const backupPath = '/src/lib/profiles/backup.ts';
		const io = '/src/lib/profiles/test-backup-io.ts';
		const { listBackups } = await import(/* @vite-ignore */ backupPath);
		const { testIO } = await import(/* @vite-ignore */ io);
		const [copy] = (await listBackups()).backups;
		const asset = copy.entries.find((entry: { kind: string }) => entry.kind === 'asset');
		const read = testIO.read;
		testIO.read = (id: string, part: number, pending: boolean) => {
			if (part !== asset.range.first) return read(id, part, pending);
			// All rows, including unpaused reminders, exist at this point.
			document.documentElement.setAttribute('data-restore-wait', '');
			return new Promise(() => {});
		};
	});
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await page.locator('[data-restore-wait]').waitFor({ state: 'attached', timeout: 18000 });
}

for (const loseIndex of [false, true]) {
	test('a killed restore stays inactive and removable ' + (loseIndex ? 'after directory loss' : 'after restart'), async ({ page: restoring, context }) => {
		await install(restoring);
		const original = await readSave(restoring);
		await create(restoring, 'Second');
		await ready(restoring, 'Second');
		const second = await readSave(restoring);
		await interruptRestore(restoring);
		// Terminate the blocked restore. Reusing the tab lets a late WebKit
		// reload interrupt directory deletion or the next app startup.
		await restoring.close();
		const page = await context.newPage();
		if (loseIndex) await loseDirectory(page);
		await page.goto('/app/settings/persona');
		if (loseIndex) {
			await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible();
			await expect(page.getByRole('button', { name: 'Restore as new companion' })).toBeVisible();
			await expect(page.getByRole('button', { name: /^Open / })).toHaveCount(2);
			await page.getByRole('button', { name: 'Open Second', exact: true }).click();
		}
		await ready(page, 'Second');
		expect(await readSave(page)).toEqual(second);
		await expect(page.getByRole('button', { name: /^Switch to / })).toHaveCount(1);
		const archived = page.getByText('Archived companions', { exact: false });
		await expect(archived).toBeVisible();
		await archived.click();
		await expect(page.getByText(/Changes were interrupted/)).toBeVisible();
		await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0);
		await page.getByRole('button', { name: 'Delete Unfinished copy?' }).click();
		await page.getByLabel('Profile name').fill('Unfinished copy');
		await page.getByRole('button', { name: 'Delete', exact: true }).click();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
		await ready(page, 'Tsuki');
		expect(await readSave(page)).toEqual(original);
		const extras = await page.evaluate(async () => (await indexedDB.databases()).map(db => db.name)
			.filter(name => name?.startsWith('utsuwa.profile.') && name.endsWith('utsuwa-db')));
		expect(extras).toEqual([second.storage]);
	});
}

test('losing the directory during a reset cannot turn half-cleared data into a fresh companion', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await page.goto('/app/settings/data');
	await waitForHydration(page, false);
	await page.evaluate(() => {
		const clear = IDBObjectStore.prototype.clear;
		IDBObjectStore.prototype.clear = function () {
			if (this.name === 'models') throw new DOMException('Disconnected', 'UnknownError');
			return clear.call(this);
		};
	});
	const reset = page.getByRole('button', { name: 'Reset Tsuki' });
	await reset.click();
	await page.getByLabel('Profile name').fill('Tsuki');
	await reset.click();
	await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible({ timeout: 18000 });
	await loseDirectory(page);
	await page.goto('/app/settings/data');
	await expect(page.getByRole('button', { name: 'Restore as new companion' })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Open / })).toHaveCount(0);
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 20000 });
	const restored = await readSave(page);
	expect(restored.storage).not.toBe(original.storage);
	expect({ ...restored, storage: original.storage }).toEqual(original);
});

test('a failed completion record stops a new profile before it writes a provider or creates storage', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await page.evaluate(() => {
		const write = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (key.startsWith('utsuwa.profiles.state.') && value === 'stage') {
				throw new DOMException('Full', 'QuotaExceededError');
			}
			return write.call(this, key, value);
		};
	});
	await create(page, 'No space', true);
	await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Storage is full', { timeout: 20000 });
	expect(await page.evaluate(async () => ({
		extra: (await indexedDB.databases()).filter(db => db.name?.startsWith('utsuwa.profile.')).length,
		keys: Object.keys(localStorage).filter(key => key.startsWith('utsuwa.profile.'))
	}))).toEqual({ extra: 0, keys: [] });
	await page.reload();
	await ready(page, 'Tsuki');
	await expect(page.locator('.companion')).toHaveCount(1);
	expect(await readSave(page)).toEqual(before);
});

test('recovery still finds verified companions when a webview cannot list databases', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await create(page, 'Second');
	await ready(page, 'Second');
	const second = await readSave(page);
	await loseDirectory(page);
	await page.addInitScript(() => Object.defineProperty(indexedDB, 'databases', { value: undefined }));
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Open Second', exact: true }).click();
	await ready(page, 'Second');
	expect(await readSave(page)).toEqual(second);
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
});
