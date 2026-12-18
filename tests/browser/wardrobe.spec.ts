import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openApp, snap, waitForHydration } from './helpers';
import { configureChat, create, install, ready, send } from './profile-helpers';

async function settings(page: Page) {
	await page.context().route(/huggingface\.co|cdn-lfs|cdn\.jsdelivr\.net/, route => route.abort());
	await page.goto('/app/settings/persona');
	await waitForHydration(page, false);
	await expect(page.getByRole('button', { name: 'Add look' })).toBeVisible();
}

async function add(page: Page, enabled = false, name = 'Rainy day') {
	await page.getByRole('button', { name: 'Add look' }).click();
	const editor = page.getByRole('dialog');
	await editor.locator('input[type=file]').setInputFiles('static/models/Vita.vrm');
	await editor.getByLabel('Look name').fill(name);
	await editor.getByLabel('Description').fill('Red raincoat');
	await editor.getByLabel('Tone hint').fill('Quietly cheerful');
	const consent = editor.getByRole('switch');
	await expect(consent).not.toBeChecked();
	if (enabled) await consent.click();
	await snap(page, 'look-add.png');
	await editor.getByRole('button', { name: 'Save look' }).click();
	await expect(editor).toHaveCount(0, { timeout: 20000 });
	await expect(page.getByRole('button', { name: 'Wear ' + name })).toBeEnabled();
}

async function status(page: Page) {
	return page.evaluate(async () => {
		const path = '/src/lib/stores/wardrobe.svelte.ts';
		const gallery = '/src/lib/stores/vrm-gallery.svelte.ts';
		const { wardrobeStore: store } = await import(/* @vite-ignore */ path);
		await store.ready;
		const { vrmGalleryStore } = await import(/* @vite-ignore */ gallery);
		return {
			id: store.group[0]?.id, active: store.active, prompt: store.prompt, count: store.group.length,
			remaining: store.remaining, base: vrmGalleryStore.activeModelId, cooldown: store.cooldown
		};
	});
}

async function turn(page: Page, look?: string) {
	await page.evaluate(async id => {
		const path = '/src/lib/stores/wardrobe.svelte.ts';
		await (await import(/* @vite-ignore */ path)).wardrobeStore.onTurn(id);
	}, look);
}

test('private looks stay local, follow the base avatar, and restart on the base look', async ({ page }) => {
	await settings(page);
	await add(page);
	const { id, base, prompt } = await status(page);
	expect(id).toMatch(/^look-[0-9a-f-]+$/);
	expect(prompt).toBeUndefined();
	await turn(page, id);
	expect((await status(page)).active).toBe('base');
	await page.getByRole('button', { name: 'Wear Rainy day' }).click();
	await expect(page.getByRole('button', { name: 'Wear Rainy day' })).toHaveAttribute('aria-pressed', 'true');
	expect(await status(page)).toMatchObject({ id, base, active: id, remaining: 3 });
	expect((await status(page)).prompt).toBeUndefined();
	await snap(page, 'look-worn.png');
	await page.locator('.model-card').filter({ hasText: 'Momo' }).click();
	await expect.poll(async () => (await status(page)).count).toBe(0);
	expect((await status(page)).active).toBe('base');
	await page.locator('.model-card').filter({ hasText: 'Tsuki' }).click();
	await page.getByRole('button', { name: /Wardrobe Tsuki/ }).click();
	await page.getByRole('button', { name: 'Wear Rainy day' }).click();
	await page.reload();
	await waitForHydration(page, false);
	expect(await status(page)).toMatchObject({ id, base, active: 'base', remaining: 0 });
	await page.getByRole('button', { name: /Wardrobe Tsuki/ }).click();
	await expect(page.locator('.look img')).toHaveCount(1);
	await page.getByRole('button', { name: 'Edit Rainy day' }).click();
	await page.getByLabel('Look name').fill('Gameday');
	await page.getByRole('switch').click();
	await page.getByRole('button', { name: 'Save look' }).click();
	await expect(page.getByRole('button', { name: 'Wear Gameday' })).toBeVisible();
	expect((await status(page)).id).toBe(id);
	expect((await status(page)).prompt.choices).toEqual([{ id, name: 'Gameday', description: 'Red raincoat' }]);
	await turn(page, id);
	expect((await status(page)).prompt.toneHint).toBe('Quietly cheerful');
	await page.getByRole('button', { name: 'Edit Gameday' }).click();
	await page.getByRole('button', { name: 'Delete look' }).click();
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	expect(await status(page)).toMatchObject({ count: 0, active: 'base' });
	expect((await status(page)).prompt).toBeUndefined();
});

test('the companion waits between changes and a manual choice always wins', async ({ page }) => {
	await settings(page);
	await add(page, true);
	const { id } = await status(page);
	await turn(page, 'wrong-id');
	expect((await status(page)).active).toBe('base');
	await turn(page, id);
	for (const remaining of [2, 1, 0]) {
		await turn(page, 'base');
		expect(await status(page)).toMatchObject({ active: id, remaining });
	}
	await turn(page, 'base');
	expect(await status(page)).toMatchObject({ active: 'base', remaining: 3 });
	await page.getByRole('button', { name: 'Wear Rainy day' }).click();
	await page.getByRole('button', { name: 'Wear Base look' }).click();
	expect((await status(page)).active).toBe('base');
	await page.getByLabel('Turns between changes').fill('0');
	await page.getByLabel('Turns between changes').blur();
	await expect.poll(async () => (await status(page)).cooldown).toBe(0);
	await turn(page, id);
	expect((await status(page)).active).toBe(id);
	await turn(page, 'base');
	expect((await status(page)).active).toBe('base');
});

test('rejects invalid, externally linked and incompatible looks while keeping the old model', async ({ page }) => {
	await settings(page);
	const before = await status(page);
	const glb = readFileSync('static/models/Vita.vrm');
	const doc = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
	function replaceJson(value: unknown) {
		const json = Buffer.from(JSON.stringify(value));
		const padding = Buffer.alloc((4 - json.length % 4) % 4, 32);
		const output = Buffer.concat([glb.subarray(0, 20), json, padding, glb.subarray(20 + glb.readUInt32LE(12))]);
		output.writeUInt32LE(output.length, 8);
		output.writeUInt32LE(json.length + padding.length, 12);
		return output;
	}
	const external: string[] = [];
	await page.route('https://example.invalid/**', async route => { external.push(route.request().url()); await route.abort(); });
	const incompatible = structuredClone(doc);
	incompatible.extensions.VRM.blendShapeMaster.blendShapeGroups = [];
	const missing = structuredClone(doc);
	delete missing.extensions.VRM.humanoid;
	for (const [file, reason] of [
		[Buffer.from('garbage'), 'readable VRM'],
		[replaceJson({ ...doc, images: [null] }), 'readable VRM'],
		[replaceJson({ ...doc, buffers: {} }), 'readable VRM'],
		[replaceJson({ ...doc, images: [{ uri: 'https://example.invalid/image.jpg' }] }), 'all textures'],
		[replaceJson(missing), 'humanoid'],
		[replaceJson(incompatible), 'blink and mood']
	] as const) {
		await page.getByRole('button', { name: 'Add look' }).click();
		const editor = page.getByRole('dialog');
		await editor.locator('input[type=file]').setInputFiles({ name: 'Broken.vrm', mimeType: 'model/vrm', buffer: file });
		await editor.getByRole('button', { name: 'Save look' }).click();
		await expect(editor.getByRole('alert')).toContainText(reason, { timeout: 15000 });
		await editor.getByRole('button', { name: 'Cancel' }).click();
		expect(await status(page)).toEqual(before);
	}
	expect(external).toEqual([]);
});

test('a live swap keeps the same companion and recovers from a renderer failure @avatar', async ({ page }) => {
	test.setTimeout(120000);
	await settings(page);
	await add(page, true);
	const id = (await status(page)).id;
	await page.getByLabel('Turns between changes').fill('0');
	await page.getByLabel('Turns between changes').blur();
	await expect.poll(async () => (await status(page)).cooldown).toBe(0);
	await openApp(page);
	const snapshot = () => page.evaluate(async () => {
		const characterPath = '/src/lib/stores/character.svelte.ts';
		const chatPath = '/src/lib/stores/chat.svelte.ts';
		const avatarPath = '/src/lib/stores/vrm.svelte.ts';
		const { characterStore } = await import(/* @vite-ignore */ characterPath);
		const { chatStore } = await import(/* @vite-ignore */ chatPath);
		const { vrmStore } = await import(/* @vite-ignore */ avatarPath);
		return {
			data: JSON.stringify([characterStore.state, chatStore.messages]),
			model: vrmStore.vrm?.meta.title, ready: !!vrmStore.headScreenPosition && !vrmStore.isLoading,
			blink: vrmStore.availableExpressions.includes('blink')
		};
	});
	const before = await snapshot();
	expect(before).toMatchObject({ model: 'AvatarSample_B', ready: true, blink: true });
	await page.evaluate(() => {
		const scene = document.querySelector('.vrm-scene')!;
		new MutationObserver(() => {
			if (scene.classList.contains('swapping')) scene.setAttribute('data-faded', 'yes');
		}).observe(scene, { attributes: true, attributeFilter: ['class'] });
	});
	await turn(page, id);
	await expect.poll(async () => (await snapshot()).model, { timeout: 20000 }).toBe('Vita');
	await expect(page.locator('.vrm-scene')).toHaveAttribute('data-faded', 'yes');
	expect(await snapshot()).toEqual({ ...before, model: 'Vita' });
	await snap(page, 'rendered-look.png');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.locator('.vrm-scene').evaluate(el => el.removeAttribute('data-faded'));
	await turn(page, 'base');
	await expect.poll(snapshot, { timeout: 20000 }).toEqual(before);
	await expect(page.locator('.vrm-scene')).not.toHaveAttribute('data-faded', 'yes');
	await page.evaluate(() => {
		const original = URL.createObjectURL;
		URL.createObjectURL = file => {
			if (file instanceof Blob && file.size > 1000000) {
				URL.createObjectURL = original;
				return original(new Blob(['damaged file']));
			}
			return original(file);
		};
	});
	await turn(page, id);
	await expect(page.getByText(/Couldn't load this look/)).toBeVisible({ timeout: 15000 });
	expect((await status(page)).active).toBe('base');
	expect(await snapshot()).toEqual(before);
	await turn(page, id);
	await turn(page, 'base');
	await turn(page, id);
	await expect.poll(async () => (await snapshot()).model, { timeout: 20000 }).toBe('Vita');
	expect((await snapshot()).data).toBe(before.data);
});

test('the IndexedDB fallback works without a file system, including custom base avatars', async ({ page }) => {
	await page.addInitScript(() => {
		if (navigator.storage) Object.defineProperty(navigator.storage, 'getDirectory', { value: undefined });
	});
	await settings(page);
	await page.getByRole('button', { name: 'Add Custom' }).click();
	await page.getByRole('dialog').locator('input[type=file]').setInputFiles('static/models/AvatarSample_B.vrm');
	await page.locator('.model-card').filter({ hasText: 'AvatarSample_B' }).click();
	await expect.poll(async () => (await status(page)).base).toMatch(/^custom-/);
	await add(page, true);
	await page.reload();
	await waitForHydration(page, false);
	const { id } = await status(page);
	await turn(page, id);
	expect((await status(page)).active).toBe(id);
	await page.evaluate(async () => {
		const storage = '/src/lib/services/storage/looks.ts';
		const names = '/src/lib/db/storage-inventory.ts';
		const { lookFiles, blobKey } = await import(/* @vite-ignore */ storage);
		const files = lookFiles((await import(/* @vite-ignore */ names)).STORAGE_INVENTORY);
		const [look] = (await files.metadata()).looks;
		await files.assets.removeItem(blobKey(look.id));
	});
	await page.reload();
	await waitForHydration(page, false);
	expect((await status(page)).prompt).toBeUndefined();
	await page.getByRole('button', { name: /Wardrobe AvatarSample_B/ }).click();
	await expect(page.getByText('File unavailable')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Wear Rainy day' })).toBeDisabled();
});

test('a chat reply can wear an enabled look without sending private descriptions or files', async ({ page }) => {
	test.setTimeout(90000);
	await install(page);
	await create(page, 'Nori');
	await ready(page, 'Nori');
	await add(page, false, 'Private uniform');
	const privateId = (await status(page)).id;
	await page.getByRole('button', { name: 'Edit Private uniform' }).click();
	await page.getByLabel('Description').fill('Private hand-stitched jacket');
	await page.getByLabel('Tone hint').fill('Private tone');
	await page.getByRole('button', { name: 'Save look' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await add(page, true);
	const chosen = (await status(page)).prompt.choices[0].id;
	await configureChat(page, 'wardrobe-test', 'gpt-4o-mini');
	const requests: string[] = [];
	await page.route('**/api/chat', async route => {
		const body = route.request().postData()!;
		requests.push(body);
		const state = { look: requests.length === 1 ? chosen : privateId };
		const reply = 'Ready.\n```json\n' + JSON.stringify(state) + '\n```';
		await route.fulfill({ contentType: 'text/plain', body: '0:' + JSON.stringify(reply) + '\n' });
	});
	await page.goto('/app');
	await waitForHydration(page, false);
	await status(page);
	await send(page, 'It is raining today.');
	expect(await status(page)).toMatchObject({ active: chosen, remaining: 3 });
	expect(requests[0]).toContain('Rainy day');
	expect(requests[0]).toContain('Red raincoat');
	expect(requests[0]).toContain(chosen);
	expect(requests[0]).not.toContain('Quietly cheerful');
	await send(page, 'Are we ready to go?');
	expect(requests[1]).toContain('Quietly cheerful');
	expect(requests[1]).toContain('cooldown');
	expect(await status(page)).toMatchObject({ active: chosen, remaining: 2 });
	for (const request of requests) {
		for (const secret of ['Private uniform', 'hand-stitched jacket', 'Private tone', privateId,
			'blob:', 'base64,', 'model/vrm', 'Vita.vrm']) expect(request).not.toContain(secret);
	}
	expect(requests).toHaveLength(2);
});
