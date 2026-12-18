import { expect, test } from '@playwright/test';
import { configureChat, create, install, readSave, ready, seed } from './profile-helpers';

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

test('restore stays unavailable until the active character has loaded', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await create(page, 'Nori');
	await ready(page, 'Nori');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');

	// Queue a write lock after the two-row directory inspection. The live
	// character read has to wait, while the backup list can load independently.
	await page.addInitScript(() => {
		const read = IDBObjectStore.prototype.getAll;
		IDBObjectStore.prototype.getAll = function (...args) {
			const request = read.apply(this, args);
			const count = args[1] ?? (args[0] as { count?: number } | null)?.count;
			if (this.transaction.db.name === 'utsuwa-db' && this.name === 'characterStates' && count === 2) {
				IDBObjectStore.prototype.getAll = read;
				const lock = this.transaction.db.transaction('characterStates', 'readwrite').objectStore('characterStates');
				const tick = () => {
					if (document.documentElement.dataset.holdRead) lock.count().onsuccess = tick;
				};
				document.documentElement.dataset.holdRead = 'yes';
				tick();
			}
			return request;
		};
	});
	await page.goto('/app/settings/data', { waitUntil: 'commit' });
	await page.locator('[data-hold-read]').waitFor({ state: 'attached' });
	const restore = page.getByRole('button', { name: 'Restore as new companion' });
	try {
		const early = await restore.waitFor({ timeout: 1200 }).then(() => true, () => false);
		expect(early).toBe(false);
	} finally {
		await page.evaluate(() => { delete document.documentElement.dataset.holdRead; });
	}
	await restore.click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 20000 });
	const copy = await readSave(page);
	expect(copy.storage).not.toBe(original.storage);
	expect({ ...copy, storage: original.storage }).toEqual(original);
});

for (const result of ['failed', 'missing', 'mismatched']) {
	test('a ' + result + ' character read after inspection opens recovery without a writable default', async ({ page }) => {
		await install(page);
		const original = await readSave(page);
		await page.addInitScript(result => {
			if (sessionStorage.getItem('failed-once')) return;
			const read = IDBObjectStore.prototype.getAll;
			IDBObjectStore.prototype.getAll = function (...args) {
				const count = args[1] ?? (args[0] as { count?: number } | null)?.count;
				if (this.transaction.db.name === 'utsuwa-db' && this.name === 'characterStates' && count === 1) {
					sessionStorage.setItem('failed-once', 'yes');
					IDBObjectStore.prototype.getAll = read;
					if (result === 'failed') throw new DOMException('Transient read failure', 'UnknownError');
					if (result === 'missing') return read.call(this, -1, 1);
					// This record would trigger a time-based update on load.
					const request = read.apply(this, args);
					request.addEventListener('success', () => {
						Object.assign(request.result[0], { id: 45, energy: 1, lastInteraction: new Date('2020-01-01') });
					});
					return request;
				}
				return read.apply(this, args);
			};
		}, result);
		await page.reload();
		await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible();
		await expect(page.locator('#character-name, .companions')).toHaveCount(0);
		await page.getByRole('button', { name: 'Try again', exact: true }).click();
		await ready(page, 'Tsuki');
		expect(await readSave(page)).toEqual(original);
	});
}

test('the first backup is usable as soon as the data page appears', async ({ page }) => {
	await seed(page);
	await page.evaluate(() => localStorage.setItem('PARAGLIDE_LOCALE', 'ru'));
	// Hold the lazy desktop coordinator after the data page module has loaded.
	// A backup clicked in this gap used to show a misleading busy warning.
	let release!: () => void;
	let intercept!: () => void;
	const held = new Promise<void>(resolve => { release = resolve; });
	const requested = new Promise<void>(resolve => { intercept = resolve; });
	await page.route(/\/src\/lib\/profiles\/ProfileBoundary\.svelte(?:\?|$)/, async route => {
		intercept();
		await held;
		await route.continue();
	});
	await page.goto('/app/settings/data', { waitUntil: 'commit' });
	const backup = page.getByRole('button', { name: 'Создать копию Tsuki', exact: true });
	try {
		await requested;
		await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
		expect(await backup.count()).toBe(0);
	} finally { release(); }

	await backup.click();
	await expect(page.getByRole('status')).toHaveText('Резервная копия проверена.', { timeout: 20000 });
	await expect(page.getByRole('alert')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Восстановить как нового компаньона' })).toBeVisible();
	const saved = await readSave(page);
	expect(saved.character[0].name).toBe('Tsuki');
	expect(saved.turns[0].content).toBe('Original private message');
});
