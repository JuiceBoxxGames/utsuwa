// Run with a local Vite server, e.g. node scripts/render-tour-stills.mjs http://localhost:5173
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
	const overlay = await browser.newPage({ viewport: { width: 360, height: 700 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
	await overlay.addInitScript(() => {
		globalThis.__utsuwaE2eNoAvatar = true;
		localStorage.setItem('colorMode', 'dark');
	});
	await overlay.goto(new URL('/overlay', process.argv[2]).href, { waitUntil: 'networkidle' });
	await overlay.locator('.chat-controls button').last().waitFor();
	await overlay.evaluate(() => document.fonts.ready);
	const controls = await overlay.locator('.chat-controls').screenshot({ omitBackground: true, animations: 'disabled' });
	if (await overlay.locator('vite-error-overlay').count()) {
		throw new Error('Vite obscured the overlay controls. Fix the dev server error and render again.');
	}
	await overlay.close();
	writeFileSync('static/landing-page/tour/overlay.png', controls);
	const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
	await page.goto(new URL('/app/settings/display', process.argv[2]).href, { waitUntil: 'networkidle' });
	const stills = await page.evaluate(async () => {
		const { createAvatar } = await import('/src/lib/components/marketing/tour/avatar.ts');
		const { companions, shot, moods } = await import('/src/lib/components/marketing/tour/motion.ts');
		const canvas = document.createElement('canvas');
		const actor = createAvatar(canvas);
		const result = {};
		const poses = [
			{ name: 'wave', gesture: 'wave', elapsed: .94 },
			{ name: 'peace', gesture: 'peace', elapsed: 1.12 },
			{ name: 'spin', gesture: 'spin', elapsed: .82 },
			{ name: 'nod', gesture: 'nod', elapsed: 1.24 },
			{ name: 'wink', gesture: 'wink', elapsed: .88 }
		];
		const frames = [
			{ name: '', chapter: 'meet', size: 640 },
			...poses.map(pose => ({ ...pose, chapter: 'motion' })),
			...moods.map(mood => ({ name: mood, chapter: 'expression', mood })),
			{ name: 'memory', chapter: 'memory' },
			{ name: 'desktop', chapter: 'desktop' },
			{ name: 'photo', chapter: 'photo' },
			{ name: 'bye', chapter: 'download' }
		];
		for (const companion of companions) {
			await actor.load(companion, new AbortController().signal);
			await actor.prepare('desktop');
			const strip = document.createElement('canvas');
			strip.width = 128 * moods.length;
			strip.height = 128;
			const faces = strip.getContext('2d');
			faces.imageSmoothingQuality = 'high';
			for (const { name, chapter, size = 500, gesture, mood, elapsed = 0 } of frames) {
				const action = gesture ? { chapter, gesture } : undefined;
				const frame = { scene: shot(chapter), time: .25, x: 0, y: 0, action, mood, elapsed };
				actor.resize(80);
				// Settle clothing and hair at low resolution before the final draw.
				for (let i = 0; i < 38; i++) actor.render(frame, 1 / 30);
				actor.resize(size);
				actor.render(frame, 0);
				const id = name ? companion.id + '-' + name : companion.id;
				result[id] = canvas.toDataURL('image/webp', name ? .87 : .92);
				if (mood) {
					const w = canvas.width;
					faces.drawImage(canvas, w * .2, w * .187, w * .60, w * .60, 128 * moods.indexOf(mood), 0, 128, 128);
				}
				if (!name) {
					const portrait = document.createElement('canvas');
					portrait.width = portrait.height = 144;
					const ctx = portrait.getContext('2d');
					ctx.imageSmoothingQuality = 'high';
					const w = canvas.width;
					ctx.drawImage(canvas, w * .242, w * .125, w * .516, w * .516, 0, 0, 144, 144);
					result[companion.id + '-face'] = portrait.toDataURL('image/webp', .91);
				}
			}
			result[companion.id + '-moods'] = strip.toDataURL('image/webp', .9);
		}
		actor.render({ scene: shot('desktop'), time: .25, x: 0, y: 0, elapsed: 0, hideOverlay: true }, 0);
		result['desktop-empty'] = canvas.toDataURL('image/webp', 0.88);
		actor.dispose();
		return result;
	});
	for (const [name, url] of Object.entries(stills)) {
		writeFileSync('static/landing-page/tour/' + name + '.webp', Buffer.from(url.split(',')[1], 'base64'));
	}
} finally {
	await browser.close();
}
