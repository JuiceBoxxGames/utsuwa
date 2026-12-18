import { test, expect, type Page } from '@playwright/test';
import { create, install, ready, readSave } from './profile-helpers';
import { snap, waitForHydration } from './helpers';

test('fresh setup, cancellation and switching preserve A while B is independent', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await page.getByRole('button', { name: 'Add companion' }).click();
	const portraits = page.getByRole('dialog').locator('.avatar img');
	await expect(portraits).toHaveCount(3);
	await expect.poll(() => portraits.evaluateAll(images =>
		images.every(image => (image as HTMLImageElement).naturalWidth === 256)
	)).toBe(true);
	await page.getByLabel('Profile name').fill('Discard me');
	await page.getByRole('button', { name: 'Cancel' }).click();
	expect(await readSave(page)).toEqual(before);
	await create(page, 'Snow');
	await ready(page, 'Snow');
	const b = await readSave(page);
	expect(b.storage).not.toEqual(before.storage);
	expect(b.character[0]).toMatchObject({ name: 'Snow', appMode: 'companion', totalInteractions: 0, affection: 0 });
	expect(b.settings).toEqual({});
	expect(b.character[0].systemPrompt).toContain('named {{char}}');
	expect(b.assets.vrm['active-model-id']).toBe('default-vita');
	expect(b.assets.vrm['model-list']).toBeUndefined();
	expect(b.facts).toEqual([]);
	expect(b.turns).toEqual([]);
	expect(b.reminders).toEqual([]);
	expect(b.sessions).toEqual([]);
	expect(b.events).toEqual([]);
	expect(b.mcp).toBeNull();
	expect(b.model).toBeNull();
	await page.getByLabel('Character name').fill('Snow B');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
	const inactive = page.locator('.companion').filter({ hasText: 'Snow' });
	await expect(inactive.locator('img')).toHaveAttribute('src', '/models/Vita.webp');
	await page.getByRole('button', { name: 'Switch to Snow' }).click();
	await ready(page, 'Snow');
	expect((await readSave(page)).character[0].name).toBe('Snow B');
});

test('a reused connection copies only the selected endpoint and key', async ({ page }) => {
	await install(page);
	await create(page, 'Sora', true);
	await ready(page, 'Sora');
	const b = await readSave(page);
	expect(b.settings).toEqual({
		providerConfigs: { openai: { apiKey: 'fixture-only', baseUrl: 'https://example.invalid/v1' } },
		addedProviders: { openai: true }
	});
	expect(b.mcp).toBeNull();
	expect(b.model).toBeNull();
});

test('a busy peer blocks activation, both windows change together and drafts stay with their author', async ({ page }) => {
	test.setTimeout(90_000);
	await install(page, true);
	const overlay = await page.context().newPage();
	await overlay.goto('/overlay');
	await waitForHydration(overlay, false);
	const busy = (value: boolean) => overlay.evaluate(async loading => {
		const store = '/src/lib/stores/chat.svelte.ts';
		(await import(/* @vite-ignore */ store)).chatStore.setLoading(loading);
	}, value);
	await busy(true);
	await create(page, 'Nori');
	await expect(page.getByRole('alert')).toContainText('Finish the current reply');
	await expect(page.getByLabel('Profile name')).toHaveValue('Nori');
	expect((await readSave(overlay)).character[0].name).toBe('Tsuki');
	await busy(false);
	await page.getByRole('button', { name: 'Create and switch' }).click();
	await ready(page, 'Nori');
	const picker = (name: string) => overlay.getByRole('button', { name: 'Switch companion, currently ' + name });
	await expect(picker('Nori')).toBeVisible({ timeout: 15000 });
	expect((await readSave(overlay)).storage).toEqual((await readSave(page)).storage);
	await page.goto('/app');
	await waitForHydration(page, false);
	const input = page.getByRole('textbox', { name: 'Message', exact: true });
	await input.fill('A private draft for Nori');
	await picker('Nori').click();
	await overlay.getByRole('button', { name: 'Tsuki', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Switch companion, currently Tsuki' })).toBeVisible({ timeout: 15000 });
	await expect(input).toHaveValue('');
	await expect(picker('Tsuki')).toBeVisible();
	await page.getByRole('button', { name: 'Switch companion, currently Tsuki' }).click();
	await page.getByRole('button', { name: 'Nori', exact: true }).click();
	await expect(picker('Nori')).toBeVisible({ timeout: 15000 });
	await expect(input).toHaveValue('A private draft for Nori');
});

test('rename, archive and restore never change profile ownership', async ({ page }) => {
	await install(page);
	await create(page, 'New one');
	await ready(page, 'New one');
	const id = (await readSave(page)).storage;
	await page.getByRole('button', { name: 'Manage New one' }).click();
	await page.getByLabel('Profile name').fill('雪');
	await page.getByRole('button', { name: 'Rename profile' }).click();
	await ready(page, '雪');
	await expect(page.getByLabel('Character name')).toHaveValue('New one');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	await page.getByRole('button', { name: 'Manage 雪' }).click();
	await page.getByRole('button', { name: 'Archive' }).click();
	await page.getByText('Archived companions', { exact: false }).click();
	await expect(page.getByRole('button', { name: 'Switch to 雪' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Restore', exact: true }).click();
	await page.getByRole('button', { name: 'Switch to 雪' }).click();
	await ready(page, '雪');
	expect((await readSave(page)).storage).toBe(id);
});

test('an unacknowledged character write blocks switching and keeps edited data for retry', async ({ page }) => {
	await install(page);
	await create(page, 'Kichi');
	await ready(page, 'Kichi');
	await page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const { db } = await import(/* @vite-ignore */ path);
		const original = db.characterStates.put;
		db.characterStates.put = async () => { throw new DOMException('Disk full', 'QuotaExceededError'); };
		Object.assign(window, { allowWrites: () => { db.characterStates.put = original; } });
	});
	await page.getByLabel('Character name').fill('Private change');
	const switchBack = page.getByRole('button', { name: 'Switch to Tsuki' });
	await switchBack.click();
	await expect(page.getByText(/Couldn't save your changes/)).toBeVisible();
	await expect(page.getByLabel('Character name')).toHaveValue('Private change');
	expect((await readSave(page)).character[0].name).toBe('Kichi');
	await page.evaluate('window.allowWrites()');
	await switchBack.click();
	await ready(page, 'Tsuki');
	await page.getByRole('button', { name: 'Switch to Kichi' }).click();
	await ready(page, 'Kichi');
	await expect(page.getByLabel('Character name')).toHaveValue('Private change');
});

test('an unreachable overlay times out without publishing a second companion', async ({ page }) => {
	await install(page, true);
	const original = await readSave(page);
	await create(page, 'Wait for peer');
	await expect(page.getByRole('alert')).toBeVisible({ timeout: 15000 });
	await expect(page.getByLabel('Profile name')).toHaveValue('Wait for peer');
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(page.locator('.companion')).toHaveCount(1);
	expect(await readSave(page)).toEqual(original);
});

test('looks follow their companion in both windows and a backup restores the exact model', async ({ page }) => {
	test.setTimeout(120000);
	await install(page, true);
	const overlay = await page.context().newPage();
	await overlay.goto('/overlay');
	await waitForHydration(overlay, false);

	const looks = (p: Page) => p.evaluate(async () => {
		const path = '/src/lib/stores/wardrobe.svelte.ts';
		const { wardrobeStore } = await import(/* @vite-ignore */ path);
		await wardrobeStore.ready;
		return { id: wardrobeStore.group[0]?.id, active: wardrobeStore.active, count: wardrobeStore.group.length,
			prompt: wardrobeStore.prompt, turns: wardrobeStore.remaining };
	});
	const hash = () => page.evaluate(async () => {
		const storage = '/src/lib/services/storage/looks.ts';
		const names = '/src/lib/db/storage-inventory.ts';
		const { lookFiles } = await import(/* @vite-ignore */ storage);
		const files = lookFiles((await import(/* @vite-ignore */ names)).STORAGE_INVENTORY);
		const [entry] = (await files.metadata()).looks;
		const file = await files.read(entry.id);
		return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())));
	});

	await page.getByRole('button', { name: 'Add look' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.locator('input[type=file]').setInputFiles('static/models/Victoria_Rubin.vrm');
	await dialog.getByLabel('Look name').fill('Formal');
	await dialog.getByLabel('Description').fill('Private to Tsuki');
	await dialog.getByRole('switch').click();
	await dialog.getByRole('button', { name: 'Save look' }).click();
	await expect(dialog).toHaveCount(0, { timeout: 20000 });
	const id = (await looks(page)).id;
	const original = await hash();
	await page.getByRole('button', { name: 'Wear Formal' }).click();
	await expect.poll(async () => (await looks(overlay)).active).toBe(id);
	expect(await looks(overlay)).toEqual(await looks(page));
	await create(page, 'Nori');
	await ready(page, 'Nori');
	await expect(overlay.getByRole('button', { name: 'Switch companion, currently Nori' })).toBeVisible();
	for (const view of [overlay, page]) {
		const state = await looks(view);
		expect(state.count).toBe(0);
		expect(state.prompt).toBeUndefined();
		expect(state.active).toBe('base');
	}
	await page.goto('/app/settings/data');
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 30000 });
	expect(await hash()).toEqual(original);
	expect(await looks(page)).toMatchObject({ id, count: 1, active: 'base' });
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Switch to Tsuki', exact: true }).click();
	await ready(page, 'Tsuki');
	expect(await hash()).toEqual(original);
});

test('long labels stay usable with a keyboard, in dark mode and on a small overlay', async ({ page }) => {
	test.setTimeout(90000);
	await install(page);
	const name = '星'.repeat(60);
	if (process.env.VISUAL_REVIEW) {
		await page.evaluate(async () => {
			const galleryPath = '/src/lib/stores/vrm-gallery.svelte.ts';
			const helperPath = '/src/lib/utils/vrm-thumbnail.ts';
			const { vrmGalleryStore: gallery } = await import(/* @vite-ignore */ galleryPath);
			const { generateVrmThumbnail } = await import(/* @vite-ignore */ helperPath);
			for (const model of gallery.models) await gallery.setModelPreview(model.id, await generateVrmThumbnail(model.url));
		});
	}
	await snap(page, 'companions.png');
	const addButton = page.getByRole('button', { name: 'Add companion' });
	await addButton.focus();
	await page.keyboard.press('Enter');
	const dialog = page.getByRole('dialog', { name: 'New companion' });
	const nameField = dialog.getByLabel('Profile name');
	await expect(nameField).toBeFocused();
	await page.keyboard.type('Tsuki');
	await expect(nameField).toHaveValue('Tsuki');
	await snap(page, 'new.png');
	await dialog.getByRole('button', { name: 'Create and switch' }).click();
	await expect(dialog.getByRole('alert')).toBeVisible();
	await dialog.getByLabel('Profile name').fill(name);
	await dialog.getByRole('radio', { name: 'Use a saved provider' }).check();
	await expect(dialog).not.toContainText('fixture-only');
	await expect(dialog).not.toContainText('never-share');
	await expect(dialog).toContainText('example.invalid');
	await snap(page, 'reuse.png');
	await page.keyboard.press('Escape');
	await expect(addButton).toBeFocused();
	await create(page, name);
	await ready(page, name);
	await page.evaluate(async () => {
		const path = '/src/lib/utils/color-mode.ts';
		(await import(/* @vite-ignore */ path)).setColorMode('dark');
	});
	await page.evaluate(async () => {
		await Promise.allSettled(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished));
	});
	await snap(page, 'long-label.png', { animations: 'disabled', scale: 'css' });
	for (const route of ['/app', '/overlay']) {
		if (route === '/overlay') await page.setViewportSize({ width: 320, height: 410 });
		await page.goto(route);
		await waitForHydration(page, false);
		const picker = page.getByRole('button', { name: 'Switch companion, currently ' + name });
		if (route === '/app') {
			expect(await picker.evaluate(el => {
				const rect = el.getBoundingClientRect();
				const other = document.querySelector('.top-left-buttons')!.getBoundingClientRect();
				return rect.left >= other.right || rect.top >= other.bottom;
			})).toBe(true);
		}
		await picker.click();
		const popover = page.locator('.profile-menu');
		await expect(popover).toBeVisible();
		await snap(page, route === '/app' ? 'quick-switch.png' : 'overlay-switch.png', { scale: 'css', animations: 'disabled' });
		await expect.poll(() => popover.evaluate(menu => {
			const rect = menu.getBoundingClientRect();
			return rect.x >= 0 && rect.right <= innerWidth && rect.y >= 0 && rect.bottom <= innerHeight;
		})).toBe(true);
		await page.keyboard.press('Escape');
		await expect(picker).toBeFocused();
	}
});
