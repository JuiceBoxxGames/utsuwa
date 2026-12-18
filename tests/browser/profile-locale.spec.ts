import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { install, readSave, ready, seed } from './profile-helpers';
import { selectOption, snap, waitForHydration } from './helpers';

test.use({ locale: 'en-US' });
const capture = { scale: 'css', animations: 'disabled' } as const;
// WebKit rounds the intersection of a fractional button edge to a device
// pixel. Require the whole control to fit to within half a CSS pixel.
const buttonVisibility = { ratio: 0.99 };

async function fits(container: Locator) {
	await expect.poll(() => container.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
}

async function open(page: Page, locale: string, section: 'persona' | 'data') {
	await seed(page);
	await page.evaluate(value => localStorage.setItem('PARAGLIDE_LOCALE', value), locale);
	await page.goto('/app/settings/' + section);
	await waitForHydration(page, false);
	await expect(page.locator('html')).toHaveAttribute('lang', locale);
	expect(await page.evaluate(() => navigator.language)).toBe('en-US');
}

for (const locale of ['ja', 'ru']) {
	const ui: Record<string, string> = JSON.parse(readFileSync('messages/' + locale + '.json', 'utf8'));
	const named = (key: string, name = 'Tsuki') => ui[key].replace('{name}', name);

	test(locale + ' companion setup and wardrobe keep labels, consent and errors in the chosen language', async ({ page }) => {
		await open(page, locale, 'persona');
		const original = await readSave(page);
		const button = (name: string) => page.getByRole('button', { name, exact: true });
		await button(ui.app_profile_add).click();
		const form = page.getByRole('dialog', { name: ui.app_profile_new });
		await expect(form.getByLabel(ui.app_profile_label)).toBeFocused();
		await expect(form.getByText(ui.app_profile_new_detail)).toBeVisible();
		await expect(form.getByLabel(ui.app_profile_fresh)).toBeChecked();
		await form.getByLabel(ui.app_profile_reuse).check();
		await expect(form.getByText(ui.app_profile_connection_hint)).toBeVisible();
		await expect(form).not.toContainText('fixture-only');
		await form.getByLabel(ui.app_profile_label).fill('Tsuki');
		await button(ui.app_profile_create).click();
		await expect(form.getByRole('alert')).toHaveText(ui.app_profile_duplicate);
		await expect(form.getByLabel(ui.app_profile_label)).toBeFocused();
		await expect(form.getByLabel(ui.app_profile_label)).toHaveAccessibleDescription(ui.app_profile_duplicate);
		await expect(form.getByRole('alert')).toBeInViewport({ ratio: 1 });
		await fits(form);
		await snap(page, locale + '-new.png', capture);
		await button(ui.app_data_cancel).click();

		await button(ui.app_look_add).click();
		const look = page.getByRole('dialog', { name: named('app_look_new', 'My own VRM') });
		await expect(look.getByRole('switch', { name: ui.app_look_enable })).toHaveAttribute('aria-checked', 'false');
		await expect(look.getByText(ui.app_look_consent)).toBeVisible();
		await expect(look.getByPlaceholder(ui.app_look_description_example)).toBeVisible();
		await expect(look.getByPlaceholder(ui.app_look_tone_example)).toBeVisible();
		await fits(look);
		await snap(page, locale + '-look.png', capture);
		await look.locator('input[type=file]').setInputFiles({
			name: '雪の夜.vrm', mimeType: 'model/vrm', buffer: Buffer.from('bad vrm')
		});
		await button(ui.app_look_save).click();
		await expect(look.getByRole('alert')).toHaveText(ui.app_look_invalid);
		await expect(look.getByRole('alert')).toBeInViewport({ ratio: 1 });
		await expect(button(ui.app_look_save)).toBeInViewport(buttonVisibility);
		await button(ui.app_data_cancel).click();
		expect(await readSave(page)).toEqual(original);
	});

	test(locale + ' a full disk leaves the existing wardrobe intact and reports the error in the editor', async ({ page }) => {
		await open(page, locale, 'persona');
		const original = await readSave(page);
		await page.getByRole('button', { name: ui.app_look_add }).click();
		const form = page.getByRole('dialog');
		await form.locator('input[type=file]').setInputFiles('static/models/Vita.vrm');
		await page.evaluate(() => {
			const write = IDBObjectStore.prototype.put;
			IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
				if (this.transaction.db.name === 'utsuwa-vrm' && key === 'wardrobe-v1') {
					throw new DOMException('Not enough space', 'QuotaExceededError');
				}
				return write.call(this, value, key);
			};
		});
		await form.getByRole('button', { name: ui.app_look_save }).click();
		await expect(form.getByRole('alert')).toHaveText(ui.app_storage_full, { timeout: 20000 });
		await expect(form.getByLabel(ui.app_look_name)).toHaveValue('Vita');
		await expect(form.getByRole('alert')).toBeInViewport({ ratio: 1 });
		await expect(form.getByRole('button', { name: ui.app_look_save })).toBeInViewport(buttonVisibility);
		await snap(page, locale + '-quota.png', capture);
		expect(await readSave(page)).toEqual(original);
	});

	test(locale + ' long profile names fit in the overlay and destructive confirmations', async ({ page }) => {
		await page.setViewportSize({ width: 320, height: 530 });
		await open(page, locale, 'persona');
		const button = (name: string) => page.getByRole('button', { name, exact: true });
		const name = (locale === 'ja' ? '夕凪' : 'Яна').repeat(20) + '🌙';
		await button(ui.app_profile_add).click();
		await page.getByLabel(ui.app_profile_label).fill(name);
		await fits(page.getByRole('dialog'));
		await button(ui.app_profile_create).click();
		await ready(page, name);
		await expect(page.getByText(ui.app_profile_setup_chat)).toBeVisible();
		await fits(page.locator('.companions'));
		await page.goto('/app/settings/data');
		await button(named('app_profile_reset', name)).click();
		await expect(button(named('app_profile_reset', name))).toBeDisabled();
		await fits(page.locator('.data-management'));
		await snap(page, locale + '-reset.png', capture);
		await page.goto('/overlay');
		await button(named('app_profile_picker', name)).click();
		await fits(page.locator('.profile-menu'));
		await button('Tsuki').click();
		await expect(button(named('app_profile_picker'))).toBeVisible({ timeout: 20000 });
		await page.goto('/app/settings/persona');
		await ready(page, 'Tsuki');
		await button(named('app_profile_edit', name)).click();
		await button(ui.app_profile_archive).click();
		await page.locator('.companions summary').click();
		await button(named('app_profile_delete_title', name)).click();
		await expect(page.getByText(named('app_profile_delete_hint', name))).toBeVisible();
		await expect(button(ui.app_set_delete)).toBeDisabled();
		await fits(page.getByRole('dialog'));
		await snap(page, locale + '-delete.png', capture);
	});

	test(locale + ' backup, import, reset and recovery use the app locale even before startup', async ({ page }) => {
		await open(page, locale, 'data');
		const original = await readSave(page);
		const button = (name: string) => page.getByRole('button', { name, exact: true });
		await expect(page.getByText(ui.app_profile_data_description)).toBeVisible();
		await button(named('app_profile_backup_now')).click();
		await expect(page.getByRole('status')).toHaveText(ui.app_profile_backup_verified, { timeout: 20000 });
		const expected = await page.evaluate(async locale => {
			const path = '/src/lib/profiles/backup.ts';
			const { listBackups } = await import(/* @vite-ignore */ path);
			const [backup] = (await listBackups()).backups;
			const timestamp = (date: string | number) => new Intl.DateTimeFormat(locale, {
				dateStyle: 'medium', timeStyle: 'medium'
			}).format(new Date(date));
			return {
				backup: timestamp(backup.createdAt),
				size: new Intl.NumberFormat(locale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 }).format(backup.bytes / 1e6),
				reminder: timestamp('2099-01-01'), exported: timestamp('2026-01-12T03:04:05Z')
			};
		}, locale);
		const backup = page.getByText(expected.backup + ' · ' + expected.size, { exact: true });
		await expect(backup).toBeVisible();
		await fits(page.locator('.data-management'));
		await snap(page, locale + '-backups.png', capture);
		await button(ui.app_profile_delete_backup).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog).toContainText(expected.backup);
		await expect(dialog).toContainText(ui.app_profile_delete_backup_detail);
		await fits(dialog);
		await dialog.getByRole('button', { name: ui.app_data_cancel }).click();
		await button(named('app_profile_reset')).click();
		await expect(page.getByText(named('app_profile_reset_confirm'))).toBeVisible();
		await expect(button(named('app_profile_reset'))).toBeDisabled();
		await button(ui.app_data_cancel).click();

		const input = page.getByLabel(ui.app_data_import_file_aria);
		const file = { name: '秋の夕暮れ.json', mimeType: 'application/json' };
		const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(ui.app_data_choose_save).click()]);
		await chooser.setFiles({ ...file, buffer: Buffer.from('{') });
		await expect(page.getByRole('alert')).toHaveText(ui.app_data_import_parse_failed);
		const [download] = await Promise.all([page.waitForEvent('download'), button(ui.app_data_download).click()]);
		const data = JSON.parse(readFileSync(await download.path(), 'utf8'));
		data.exportedAt = '2026-01-12T03:04:05Z';
		await input.setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(data)) });
		await expect(page.getByText(expected.exported)).toBeVisible();
		await expect(page.getByText(ui.app_profile_import, { exact: true })).toBeVisible();
		await expect(page.locator('input[value="new"]')).toBeChecked();
		await page.locator('input[value="replace"]').check();
		await expect(page.getByLabel(named('app_profile_confirm_target'))).toBeVisible();
		await expect(button(ui.app_data_import)).toBeDisabled();
		await fits(page.locator('.data-management'));
		await button(ui.app_data_cancel).click();
		expect(await readSave(page)).toEqual(original);

		// An unreadable original bypasses the normal layout. Restore as a
		// separate copy and keep the original bytes available for repair.
		await page.evaluate(() => localStorage.setItem('utsuwa-settings', '{"broken'));
		await page.reload();
		await expect(page.getByRole('heading', { name: ui.app_profile_recovery })).toBeVisible();
		await expect(page.locator('html')).toHaveAttribute('lang', locale);
		await expect(page).toHaveTitle(ui.app_profile_recovery);
		await expect(page.getByText('Tsuki · ' + expected.backup)).toBeVisible();
		await fits(page.locator('main'));
		await snap(page, locale + '-recovery.png', capture);
		await button(ui.app_profile_restoring).click();
		await expect(button(named('app_profile_backup_now', named('app_profile_copy')))).toBeVisible({ timeout: 25000 });
		await expect(page.getByText(ui.app_profile_paused_reminders)).toBeVisible();
		await expect(page.getByText(expected.reminder, { exact: true })).toBeVisible();
		await expect(button(ui.app_profile_resume_reminder)).toBeVisible();
		await fits(page.locator('.data-management'));
		const restored = await readSave(page);
		expect(restored.storage).not.toBe(original.storage);
		expect({ ...restored, storage: original.storage }).toEqual(original);
		expect(await page.evaluate(() => localStorage.getItem('utsuwa-settings'))).toBe('{"broken');
	});
}

test('a language reload waits for both windows to finish and keeps each draft and the original save', async ({ page }) => {
	await install(page, true);
	const beforeOverlay = await readSave(page);
	const overlay = await page.context().newPage();
	await overlay.goto('/overlay');
	await waitForHydration(overlay, false);
	// Opening chat fills in the missing summary on this legacy session.
	const original = {
		...beforeOverlay,
		sessions: [{
			...beforeOverlay.sessions[0], emotionalArc: '', keyTopics: ['message', 'original', 'private'],
			summary: 'You talked about message, original, and private.'
		}]
	};
	await expect.poll(() => readSave(page)).toEqual(original);
	const loading = (active: boolean) => overlay.evaluate(async active => {
		const path = '/src/lib/stores/chat.svelte.ts';
		(await import(/* @vite-ignore */ path)).chatStore.setLoading(active);
	}, active);
	const draft = (window: Page, text?: string) => window.evaluate(async text => {
		const path = '/src/lib/stores/chat-draft.svelte.ts';
		const { chatDraftStore } = await import(/* @vite-ignore */ path);
		if (text) chatDraftStore.draft = text;
		return chatDraftStore.draft;
	}, text);
	await draft(page, 'main draft');
	await draft(overlay, 'overlay draft');
	await loading(true);
	const language = page.getByLabel('Language', { exact: true });
	await selectOption(page, language, 'ja');
	await expect(page.getByRole('alert')).toContainText('Finish the current reply');
	await expect(language).toHaveText('English');
	await expect(overlay.locator('html')).toHaveAttribute('lang', 'en');
	await loading(false);
	await selectOption(page, language, 'ja');
	for (const view of [page, overlay]) {
		await expect(view.locator('html')).toHaveAttribute('lang', 'ja');
		await waitForHydration(view, false);
	}
	await expect(page.getByRole('button', { name: 'コンパニオンを追加' })).toBeVisible();
	expect(await draft(page)).toBe('main draft');
	expect(await draft(overlay)).toBe('overlay draft');
	expect(await readSave(page)).toEqual(original);
});

test('a failed language write keeps the selected language, shows a localized retry and leaves data intact', async ({ page }) => {
	await open(page, 'ja', 'persona');
	const original = await readSave(page);
	const ja = JSON.parse(readFileSync('messages/ja.json', 'utf8'));
	await page.evaluate(() => {
		const write = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (key === 'PARAGLIDE_LOCALE' && value === 'ru') {
				Storage.prototype.setItem = write;
				throw new DOMException('Storage full', 'QuotaExceededError');
			}
			return write.call(this, key, value);
		};
	});
	const language = page.getByLabel(ja.app_set_language, { exact: true });
	await selectOption(page, language, 'ru');
	const alert = page.getByRole('alert');
	await expect(alert).toHaveText(ja.app_set_language_failed);
	await expect(alert).toBeInViewport({ ratio: 1 });
	await expect(language).toHaveText('日本語');
	expect(await page.evaluate(() => localStorage.getItem('PARAGLIDE_LOCALE'))).toBe('ja');
	await alert.getByRole('button', { name: ja.app_ui_close }).click();
	await expect(alert).toHaveCount(0);
	await selectOption(page, language, 'ru');
	await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
	await waitForHydration(page, false);
	await expect(page.getByLabel('Язык', { exact: true })).toHaveText('Русский');
	expect(await readSave(page)).toEqual(original);
});

test('the overlay catches a language update that arrives while it is checking the directory', async ({ page }) => {
	await install(page, true, 1);
	const overlay = await page.context().newPage();
	await overlay.goto('/overlay');
	await waitForHydration(overlay, false);
	await expect(overlay.getByRole('button', { name: 'Switch companion, currently Tsuki' })).toBeAttached();
	await overlay.evaluate(() => {
		// WebViews can deliver the coordinator release before the corresponding
		// storage event. Hold the new value until that release reads IndexedDB.
		const read = Storage.prototype.getItem;
		const key = 'PARAGLIDE_LOCALE';
		let delayed = true;
		window.addEventListener('storage', event => {
			if (event.key === key && event.isTrusted) event.stopImmediatePropagation();
		}, true);
		Storage.prototype.getItem = function (name) {
			const value = read.call(this, name);
			return delayed && name === key && value === 'ja' ? 'en' : value;
		};
		const get = IDBObjectStore.prototype.get;
		IDBObjectStore.prototype.get = function (id) {
			const result = get.call(this, id);
			if (this.transaction.db.name === 'utsuwa.profiles.v1' && read.call(localStorage, key) === 'ja' && delayed) {
				delayed = false;
				sessionStorage.setItem('test-delivery', 'during-release');
				window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'ja', storageArea: localStorage }));
			}
			return result;
		};
	});
	await selectOption(page, page.getByLabel('Language', { exact: true }), 'ja');
	await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
	await expect(overlay.locator('html')).toHaveAttribute('lang', 'ja');
	await expect(overlay.getByRole('button', { name: 'コンパニオンを切り替える、現在はTsuki' })).toBeAttached();
	expect(await overlay.evaluate(() => sessionStorage.getItem('test-delivery'))).toBe('during-release');
});

test('a failed restore reports full storage and retries the same backup without changing the original', async ({ page }) => {
	await open(page, 'ru', 'data');
	const ui = JSON.parse(readFileSync('messages/ru.json', 'utf8'));
	const original = await readSave(page);
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	await button(ui.app_profile_backup_now.replace('{name}', 'Tsuki')).click();
	await expect(page.getByText(ui.app_profile_backup_verified)).toBeVisible();
	const blockNewSettings = () => page.evaluate(() => {
		const write = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (key.startsWith('utsuwa.profiles.state.') && localStorage.getItem(key) === null) {
				Storage.prototype.setItem = write;
				throw new DOMException('Storage full', 'QuotaExceededError');
			}
			return write.call(this, key, value);
		};
	});
	await blockNewSettings();
	// A first switch also creates an automatic backup. Keep testing the
	// original manual copy after both backups appear in recovery.
	const restore = button(ui.app_profile_restoring).last();
	await restore.click();
	await expect(page.getByRole('alert')).toHaveText(ui.app_storage_full);
	expect(await readSave(page)).toEqual(original);

	// Fail the same write when a damaged setting makes the original
	// unreadable and the user needs a local backup to get back in.
	await page.evaluate(() => localStorage.setItem('utsuwa-settings', '{"broken'));
	await page.reload();
	await expect(page.getByRole('heading', { name: ui.app_profile_recovery })).toBeVisible();
	await expect(restore).toBeVisible();
	await blockNewSettings();
	await restore.click();
	await expect(page.getByRole('alert')).toHaveText(ui.app_storage_full);
	await expect(restore).toBeEnabled();
	await restore.click();
	await expect(button(ui.app_profile_backup_now.replace('{name}', ui.app_profile_copy.replace('{name}', 'Tsuki')))).toBeVisible();
	const recovered = await readSave(page);
	expect(recovered.storage).not.toBe(original.storage);
	expect({ ...recovered, storage: original.storage }).toEqual(original);
	expect(await page.evaluate(() => localStorage.getItem('utsuwa-settings'))).toBe('{"broken');
});
