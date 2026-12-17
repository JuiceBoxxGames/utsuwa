import { expect, test } from '@playwright/test';
import { openApp, selectOption, waitForHydration } from './helpers';

test('Lokutor uses a separate key, an anonymous catalog and the saved voice', async ({ page }) => {
	const requests: string[] = [];
	await page.route('**/api/tts/lokutor', (route) => {
		requests.push(route.request().method());
		expect(route.request().headers().authorization).toBeUndefined();
		return route.fulfill({ json: { data: [
			{ id: 'F1', name: 'Claire' }, { id: 'M3', name: 'Lucas' }, { id: 'invalid', name: 'Unknown' }
		] } });
	});
	await openApp(page);
	await page.evaluate(async () => {
		const modulesPath = '/src/lib/stores/modules.svelte.ts';
		const settingsPath = '/src/lib/stores/settings.svelte.ts';
		const { modulesStore } = await import(/* @vite-ignore */ modulesPath);
		const { settingsStore } = await import(/* @vite-ignore */ settingsPath);
		settingsStore.setProviderConfig('openai-tts', { apiKey: 'other-provider-key' });
		await modulesStore.setModuleEnabled('speech', true);
	});
	await page.goto('/app/settings/tts');
	await waitForHydration(page);
	await page.locator('.content .dropdown-trigger').click();
	await page.getByRole('menuitem', { name: 'Lokutor', exact: true }).click();
	const key = page.getByLabel('API Key', { exact: true });
	await expect(key).toHaveValue('');
	const voice = page.locator('#lokutor-voice');
	await expect(voice).toHaveText('Claire · F1');
	await expect(page.getByText(/server forwards your Lokutor key/)).toBeVisible();
	await expect(page.locator('.model-dropdown-trigger')).toHaveCount(0);
	await expect(page.locator('input[type=range]')).toHaveCount(0);
	expect(requests).toEqual([]);
	await key.fill('lokutor-only');
	await key.press('Tab');
	await expect.poll(() => requests).toEqual(['GET']);
	await voice.click();
	await expect(page.getByRole('option')).toHaveCount(2);
	await page.getByRole('option', { name: /Lucas/ }).click();
	await page.reload();
	await expect(key).toHaveValue('lokutor-only');
	await expect(voice).toHaveText('Lucas · M3');
	await expect.poll(() => requests).toEqual(['GET', 'GET']);
	const saved = await page.evaluate(async () => {
		const modulesPath = '/src/lib/stores/modules.svelte.ts';
		const settingsPath = '/src/lib/stores/settings.svelte.ts';
		const { settingsStore } = await import(/* @vite-ignore */ settingsPath);
		const { modulesStore } = await import(/* @vite-ignore */ modulesPath);
		return {
			speech: modulesStore.getModuleSettings('speech'),
			otherKey: settingsStore.getProviderConfig('openai-tts').apiKey
		};
	});
	expect(saved.speech).toMatchObject({ activeProvider: 'lokutor', activeVoiceId: 'M3', activeModel: 'versa-2.0' });
	expect(saved.otherKey).toBe('other-provider-key');
});

test('onboarding keeps all ten voices if the public catalog fails', async ({ page }) => {
	await page.route('**/api/tts/lokutor', (route) => route.fulfill({ status: 502 }));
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
	await page.getByRole('menuitem', { name: 'Lokutor', exact: true }).click();
	await expect(next).toBeDisabled();
	const lookup = page.waitForResponse('**/api/tts/lokutor');
	await dialog.getByLabel('Voice API key').fill('browser-test-only');
	await lookup;
	await expect(dialog.getByText(/Japanese, Chinese and Korean/)).toBeVisible();
	const voice = dialog.locator('#lokutor-voice');
	await voice.click();
	await expect(page.getByRole('option')).toHaveCount(10);
	await page.keyboard.press('Escape');
	await selectOption(page, voice, 'F4');
	await expect(voice).toHaveText('Maria · F4');
	await expect(next).toBeEnabled();
});

test('the hosted speech route rejects missing credentials and malformed inputs', async ({ request }) => {
	const path = '/api/tts/lokutor';
	expect((await request.post(path, { data: { input: 'Hello.', voice: 'M1' } })).status()).toBe(401);
	const invalid = await request.post(path, {
		headers: { Authorization: 'Bearer browser-test-only' },
		data: { input: 'Hello.', voice: 'invalid' }
	});
	expect(invalid.status()).toBe(400);
});
