import { expect, test } from '@playwright/test';
import { openApp, waitForHydration } from './helpers';

for (const entry of ['Settings', 'onboarding']) {
	test(`${entry} shows the imported avatar preview without selecting the model`, async ({ page }) => {
		if (entry === 'Settings') {
			await page.goto('/app/settings/persona');
			await waitForHydration(page, false);
			await page.getByRole('button', { name: 'Add Custom' }).click();
		} else {
			await openApp(page, {}, false);
			await page.getByRole('button', { name: 'Get started' }).click();
			await page.getByRole('button', { name: 'Upload VRM', exact: true }).click();
		}

		// Vita is a bundled VRM with embedded artwork. Import it as a new file.
		await page.locator('input[type=file][accept*="vrm"]').setInputFiles('static/models/Vita.vrm');
		const card = page.locator('.model-card').filter({ hasText: 'Vita' });
		await expect(card).toBeVisible();
		await expect(card.locator('img')).toBeVisible({ timeout: 15_000 });
		await expect(card).not.toHaveClass(/\bactive\b/);

		await page.reload();
		if (entry === 'onboarding') await page.getByRole('button', { name: 'Get started' }).click();
		await expect(card.locator('img')).toBeVisible();
	});
}

test('a late thumbnail cannot restore a deleted preview or replace a second import', async ({ page }) => {
	await page.goto('/app/settings/persona');
	await waitForHydration(page, false);
	const result = await page.evaluate(async () => {
		const path = '/src/lib/stores/vrm-gallery.svelte.ts';
		const { vrmGalleryStore: gallery } = await import(/* @vite-ignore */ path);
		await gallery.whenReady();
		const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=';
		const model = await (await fetch('/models/Vita.vrm')).blob();
		await gallery.addModel(new File([model], 'First.vrm'), png);
		const first = gallery.models.at(-1).id;
		await gallery.addModel(new File([model], 'Second.vrm'), png);
		const removing = gallery.removeModel(first);
		const gone = !gallery.models.some((model: { id: string }) => model.id === first);
		await gallery.setModelPreview(first, 'during removal');
		await removing;
		await gallery.setModelPreview(first, 'late');
		const saved = await new Promise((resolve, reject) => {
			const open = indexedDB.open('utsuwa-vrm');
			open.onerror = () => reject(open.error);
			open.onsuccess = () => {
				const db = open.result;
				const read = db.transaction('models').objectStore('models').get('model-preview-v2-' + first);
				read.onsuccess = () => resolve(read.result);
				read.onerror = () => reject(read.error);
				db.close();
			};
		});
		return { gone, removed: saved === undefined, second: gallery.models.at(-1).previewUrl === png };
	});
	expect(result).toEqual({ gone: true, removed: true, second: true });
});
