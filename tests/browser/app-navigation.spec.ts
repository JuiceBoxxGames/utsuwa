import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

// Also run with TAURI_ENV_PLATFORM=linux to exercise the WebKitGTK build.
test('Settings and Brain open without requesting a native transition on Linux desktop', async ({ page }) => {
	await openApp(page);
	await page.evaluate(() => {
		// Count attempts even on engines that do not expose the API.
		document.documentElement.dataset.transition = 'unused';
		Object.defineProperty(document, 'startViewTransition', {
			value: (update: () => Promise<void>) => {
				document.documentElement.dataset.transition = 'used';
				void update();
			}
		});
	});
	const expected = process.env.TAURI_ENV_PLATFORM === 'linux' ? 'unused' : 'used';

	await page.getByRole('button', { name: 'Controls', exact: true }).click();
	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	await expect(page).toHaveURL(/\/app\/settings\/persona$/);
	await expect(page.locator('html')).toHaveAttribute('data-transition', expected);

	await page.getByRole('link', { name: 'Utsuwa home', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Open memory graph' })).toBeVisible();
	await page.evaluate(() => { document.documentElement.dataset.transition = 'unused'; });
	await page.getByRole('button', { name: 'Open memory graph' }).click();
	await expect(page).toHaveURL(/\/app\/settings\/memory\?view=graph$/);
	await expect(page.locator('html')).toHaveAttribute('data-transition', expected);
});
