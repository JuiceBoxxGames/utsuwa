import { test, expect } from '@playwright/test';
import { openApp } from './helpers';

test('onboarding offers Drama 3 alongside the default Fish Audio model', async ({ page }) => {
	await openApp(page, {}, false);
	const dialog = page.getByRole('dialog', { name: 'Set up your companion' });
	await dialog.getByRole('button', { name: 'Get started' }).click();
	const next = dialog.getByRole('button', { name: 'Next', exact: true });
	await next.click();
	await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Mika');
	await next.click();
	await dialog.getByRole('button', { name: /^Companion A friendly/ }).click();
	await next.click();
	await dialog.getByRole('button', { name: 'Set up later', exact: true }).click();
	await dialog.getByRole('switch', { name: 'Spoken replies' }).check();
	await dialog.locator('.dropdown-trigger').click();
	await page.getByRole('menuitem', { name: 'Fish Audio', exact: true }).click();
	await dialog.getByLabel('Voice API key').fill('browser-test-only');
	await dialog.getByRole('button', { name: 'S2.1 Pro', exact: true }).click();
	await page.locator('.model-item').filter({ hasText: 'Drama 3' }).click();
	await expect(dialog.locator('.model-dropdown-trigger')).toHaveText('Drama 3');
});
