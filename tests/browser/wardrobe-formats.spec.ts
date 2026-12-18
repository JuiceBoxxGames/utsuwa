import { test, expect } from '@playwright/test';
import { openApp, waitForHydration } from './helpers';

// The bundled avatars all use VRM 0.x. Build a tiny independent VRM 1.0
// fixture with the required humanoid bones and two actual morph targets.
// The oversized skeleton also exercises the camera warning.
function vrm1() {
	const nodes: { name: string; translation: number[]; children?: number[]; mesh?: number }[] = [];
	const humanBones: Record<string, { node: number }> = {};
	function bone(name: string, x: number, y: number, parent?: number) {
		const node = nodes.push({ name, translation: [x, y, 0] }) - 1;
		if (parent !== undefined) (nodes[parent].children ??= []).push(node);
		humanBones[name] = { node };
		return node;
	}
	const hips = bone('hips', 0, 2);
	const spine = bone('spine', 0, 0.9, hips);
	const head = bone('head', 0, 0.9, spine);
	for (const side of ['left', 'right']) {
		const sign = side === 'left' ? 1 : -1;
		const thigh = bone(side + 'UpperLeg', sign * 0.24, 0, hips);
		const shin = bone(side + 'LowerLeg', 0, -0.9, thigh);
		bone(side + 'Foot', 0, -0.95, shin);
		const upper = bone(side + 'UpperArm', sign * 0.38, 0.5, spine);
		const lower = bone(side + 'LowerArm', sign * 0.6, 0, upper);
		bone(side + 'Hand', sign * 0.55, 0, lower);
	}
	const face = nodes.push({ name: 'face', mesh: 0, translation: [0, 0, 0] }) - 1;
	nodes[head].children = [face];
	const bytes = Buffer.from(new Float32Array([
		-0.25, -0.2, 0, 0.25, -0.2, 0, 0, 0.2, 0.1,
		0, 0, 0, 0, 0, 0, 0, -0.12, 0,
		0, 0.1, 0, 0, 0.1, 0, 0, 0, 0
	]).buffer);
	const accessor = (bufferView: number, min: number[], max: number[]) =>
		({ bufferView, componentType: 5126, type: 'VEC3', count: 3, min, max });
	const expression = (index: number) => ({ morphTargetBinds: [{ node: face, index, weight: 1 }] });
	const json = Buffer.from(JSON.stringify({
		asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [hips] }], nodes,
		extensionsUsed: ['VRMC_vrm'],
		extensions: { VRMC_vrm: {
			specVersion: '1.0', humanoid: { humanBones },
			meta: { name: 'Version one', authors: ['Utsuwa tests'], licenseUrl: 'https://vrm.dev/licenses/1.0/' },
			expressions: { preset: { blink: expression(0), happy: expression(1) } }
		} },
		meshes: [{ primitives: [{ attributes: { POSITION: 0 }, targets: [{ POSITION: 1 }, { POSITION: 2 }] }], weights: [0, 0] }],
		buffers: [{ byteLength: bytes.byteLength }],
		bufferViews: [0, 36, 72].map(byteOffset => ({ buffer: 0, byteOffset, byteLength: 36, target: 34962 })),
		accessors: [
			accessor(0, [-0.25, -0.2, 0], [0.25, 0.2, 0.1]),
			accessor(1, [0, -0.12, 0], [0, 0, 0]),
			accessor(2, [0, 0, 0], [0, 0.1, 0])
		]
	}));
	const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
	const header = Buffer.alloc(20);
	header.write('glTF');
	header.writeUInt32LE(2, 4);
	header.writeUInt32LE(28 + padded.length + bytes.length, 8);
	header.writeUInt32LE(padded.length, 12);
	header.write('JSON', 16);
	const bin = Buffer.alloc(8);
	bin.writeUInt32LE(bytes.length, 0);
	bin.write('BIN', 4);
	return Buffer.concat([header, padded, bin, bytes]);
}

test('VRM 1.0 imports with a height warning and loads its real expressions over a VRM 0.x base @avatar', async ({ page }) => {
	test.setTimeout(90000);
	await page.context().route(/huggingface\.co|cdn-lfs|cdn\.jsdelivr\.net/, route => route.abort());
	await page.goto('/app/settings/persona');
	await waitForHydration(page, false);
	await page.getByRole('button', { name: 'Add look' }).click();
	const dialog = page.getByRole('dialog');
	await dialog.locator('input[type=file]').setInputFiles({ name: 'Tall.VRM', mimeType: 'model/vrm', buffer: vrm1() });
	await dialog.getByRole('switch').click();
	await dialog.getByRole('button', { name: 'Save look' }).click();
	await expect(dialog).toHaveCount(0, { timeout: 15000 });
	await expect(page.getByText('This look differs in height by over 20%', { exact: false })).toBeVisible();
	await openApp(page);
	const model = () => page.evaluate(async () => {
		const path = '/src/lib/stores/vrm.svelte.ts';
		const { vrmStore } = await import(/* @vite-ignore */ path);
		return [vrmStore.vrm?.meta.metaVersion, vrmStore.vrm?.meta.name, ...vrmStore.availableExpressions];
	});
	expect((await model())[0]).toBe('0');
	await page.evaluate(async () => {
		const path = '/src/lib/stores/wardrobe.svelte.ts';
		const { wardrobeStore } = await import(/* @vite-ignore */ path);
		await wardrobeStore.ready;
		await wardrobeStore.onTurn(wardrobeStore.group[0].id);
	});
	await expect.poll(model, { timeout: 15000 }).toEqual(expect.arrayContaining(['1', 'Version one', 'blink', 'happy']));
});
