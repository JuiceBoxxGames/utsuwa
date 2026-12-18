import { expect, test } from '@playwright/test';
import { selectOption, waitForHydration } from './helpers';
import { readSave, seed } from './profile-helpers';

test('the clean app subdomain saves the language and reloads the same settings page', async ({ page, baseURL }) => {
	// Mirror the production rewrite locally. Paraglide must see /settings/data,
	// while SvelteKit serves the same HTML as /app/settings/data.
	const origin = 'https://app.utsuwa.ai';
	await page.routeWebSocket('wss://app.utsuwa.ai/**', () => {}); // No HMR on the mock origin.
	await page.route(`${origin}/**`, async (route) => {
		const { pathname, search } = new URL(route.request().url());
		const path = pathname.startsWith('/settings/') ? '/app' + pathname : pathname;
		const response = await route.fetch({ url: baseURL + path + search, maxRedirects: 0 });
		await route.fulfill({ response });
	});
	const url = `${origin}/settings/data?view=all`;
	await page.goto(url);
	await expect(page.getByRole('heading', { name: 'Data Management' })).toBeVisible();
	await selectOption(page, page.getByLabel('Language', { exact: true }), 'ja');
	await expect(page.getByRole('heading', { name: 'データ管理' })).toBeVisible();
	await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
	await expect(page).toHaveURL(url);
	await page.reload();
	await expect(page.getByLabel('言語')).toHaveText('日本語');
	await selectOption(page, page.getByLabel('言語'), 'ru');
	await expect(page.getByRole('heading', { name: 'Управление данными' })).toBeVisible();
	await expect(page.getByLabel('Язык')).toHaveText('Русский');
	await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
	await expect(page).toHaveURL(url);
});

test('the app and overlay follow the saved language, while the site follows the URL', async ({ page, context }) => {
	await context.addInitScript(() => { Object.assign(globalThis, { __utsuwaE2eNoAvatar: true }); });
	await context.route(/huggingface\.co|cdn-lfs|cdn\.jsdelivr\.net/, (route) => route.abort());
	await page.goto('/app/settings/data');
	await waitForHydration(page);
	const overlay = await context.newPage();
	await overlay.goto('/overlay');
	await waitForHydration(overlay, false);
	await expect(overlay.getByLabel('Camera settings')).toBeAttached();
	await selectOption(page, page.getByLabel('Language', { exact: true }), 'ru');
	await expect(page.getByRole('heading', { name: 'Управление данными' })).toBeVisible();
	await expect(overlay.getByLabel('Настройки камеры')).toBeAttached();
	await overlay.close();
	await page.goto('/ja');
	await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
	await page.goto('/');
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await page.goto('/app/settings/data');
	await expect(page.getByLabel('Язык')).toHaveText('Русский');
});

test('the generated locale matcher recognizes desktop window roots and nested routes', async ({ page }) => {
	await page.goto('/app/settings/data');
	const expected = {
		'https://app.utsuwa.ai/': 'localStorage',
		'tauri://localhost/app': 'localStorage',
		'tauri://localhost/app/settings/persona': 'localStorage',
		'tauri://localhost/overlay': 'localStorage',
		'http://tauri.localhost/app': 'localStorage',
		'http://tauri.localhost/overlay': 'localStorage',
		'https://www.utsuwa.ai/app': 'localStorage',
		'https://www.utsuwa.ai/apple': 'url',
		'https://www.utsuwa.ai/overlayed': 'url',
		'https://docs.utsuwa.ai/': 'url'
	};
	const strategies = await page.evaluate(async (urls) => {
		const path = '/src/lib/paraglide/runtime.js';
		const { getStrategyForUrl } = await import(/* @vite-ignore */ path);
		return Object.fromEntries(urls.map((url) => [url, getStrategyForUrl(url)[0]]));
	}, Object.keys(expected));
	expect(strategies).toEqual(expected);
});

test.describe('first launch with full local storage', () => {
	test.use({ locale: 'ja-JP' });
	for (const desktop of [false, true]) {
		test((desktop ? 'desktop and recovery' : 'web') + ' can read the browser language without saving it', async ({ page }) => {
			if (desktop) await seed(page);
			await page.addInitScript(() => {
				const write = Storage.prototype.setItem;
				Storage.prototype.setItem = function (key, value) {
					if (key === 'PARAGLIDE_LOCALE') throw new DOMException('Storage full', 'QuotaExceededError');
					return write.call(this, key, value);
				};
			});
			await page.goto('/app/settings/data');
			await expect(page.getByRole('heading', { name: 'データ管理' })).toBeVisible();
			await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
			await expect(page.getByLabel('言語', { exact: true })).toHaveText('日本語');
			expect(await page.evaluate(() => localStorage.getItem('PARAGLIDE_LOCALE'))).toBeNull();
			if (!desktop) return;

			const original = await readSave(page);
			expect(original.character[0].name).toBe('Tsuki');
			await page.evaluate(() => localStorage.setItem('utsuwa-settings', '{"broken'));
			await page.reload();
			await expect(page.getByRole('heading', { name: 'このコンパニオンを開けませんでした' })).toBeVisible();
			await expect(page.getByRole('button', { name: '再試行' })).toBeVisible();
			await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
			expect(await page.evaluate(() => localStorage.getItem('utsuwa-settings'))).toBe('{"broken');
			await page.evaluate(settings => localStorage.setItem('utsuwa-settings', JSON.stringify(settings)), original.settings);
			await page.getByRole('button', { name: '再試行' }).click();
			await expect(page.getByRole('heading', { name: 'データ管理' })).toBeVisible();
			expect(await readSave(page)).toEqual(original);
		});
	}
});
