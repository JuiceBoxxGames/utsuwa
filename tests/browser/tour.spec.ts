import { expect, test, type Page } from '@playwright/test';
import { selectOption, snap } from './helpers';

const tour = (page: Page) => page.getByRole('region', { name: 'Explore Utsuwa' });

const storyNav = (page: Page) => tour(page).getByRole('navigation', { name: 'Explore Utsuwa' });

async function goTo(page: Page, name: string) {
	const button = storyNav(page).getByRole('button', { name, exact: true });
	await button.click();
	await expect(button).toHaveAttribute('aria-current', 'step');
	await expect(tour(page)).toHaveAttribute('data-settled', 'true');
	await expect.poll(() => page.evaluate(() => {
		const chapter = document.querySelector('.tour-scene.arrived')!;
		return Math.abs(chapter.getBoundingClientRect().top);
	})).toBeLessThan(2);
}

test('the same live model moves through the tour and makes a local postcard @avatar', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	const requests: string[] = [];
	page.on('request', req => {
		const path = new URL(req.url()).pathname;
		if (path.startsWith('/api/') || /\.(vrma?\.gz|mp4)$|\/overlay\.png$/.test(path)) requests.push(path);
	});
	await page.goto('/');
	const story = tour(page);
	await expect(story.locator('.portrait.live')).toHaveCount(1, { timeout: 20_000 });
	expect(requests.slice().sort()).toEqual([
		'/landing-page/tour/VRMA_02.vrma.gz',
		'/landing-page/tour/idle_5.vrma.gz',
		'/landing-page/tour/tsuki.vrm.gz'
	]);
	await expect(story.locator('audio, video')).toHaveCount(0);
	await expect(story.getByRole('button', { name: 'Tsuki', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await story.getByRole('button', { name: 'Yuki', exact: true }).click();
	await expect(story.getByRole('img', { name: 'Yuki, a 3D companion' })).toBeAttached();
	await expect(story.locator('.portrait.live')).toHaveCount(1, { timeout: 15_000 });
	await snap(page, 'yuki.png');
	await goTo(page, 'Motion');
	await story.getByRole('button', { name: 'Twirl' }).click();
	await expect(story.locator('.response')).toHaveText('One more spin?');
	await goTo(page, 'Expressions');
	await story.getByRole('button', { name: 'Curious' }).click();
	await expect(story).toHaveAttribute('data-mood', 'curious');
	const canvas = await story.locator('.portrait.live canvas').elementHandle();
	const language = page.getByRole('banner').locator('.language-trigger');
	await selectOption(page, language, 'ja');
	await expect(language).toHaveAccessibleName('言語');
	await expect(page.locator('#expression .site-h2')).toHaveText('表情にも、気持ちが出る。');
	await selectOption(page, language, 'en');
	await expect(story).toHaveAttribute('data-mood', 'curious');
	expect(await canvas.evaluate(node => node === document.querySelector('.portrait.live canvas'))).toBe(true);
	await goTo(page, 'Memory');
	await story.getByRole('button', { name: 'Arcade' }).click();
	await expect(story.locator('.tour-dialogue').getByRole('status')).toContainText('rhythm game');
	await snap(page, 'memory.png');
	await goTo(page, 'Photo mode');
	await story.getByRole('button', { name: 'Change pose' }).click();
	await story.getByRole('button', { name: 'Take a photo' }).click();
	const photo = story.getByRole('img', { name: 'A postcard of Yuki' });
	await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1080);
	const save = story.getByRole('link', { name: 'Save photo' });
	await expect(save).toHaveAttribute('download', 'utsuwa-yuki.jpg');
	await expect(save).toHaveAttribute('href', /^data:image\/jpeg/);
	await snap(page, 'postcard.png');
	await story.getByRole('button', { name: 'Retake' }).click();
	await expect(photo).toHaveCount(0);
	await goTo(page, 'Meet');
	await expect(story.getByRole('button', { name: 'Yuki', exact: true })).toHaveAttribute('aria-pressed', 'true');
	await story.getByRole('button', { name: 'Pause animations' }).click();
	await expect(story.getByRole('button', { name: 'Play animations' })).toBeVisible();
	expect(requests.filter(url => url.endsWith('.vrm.gz'))).toEqual([
		'/landing-page/tour/tsuki.vrm.gz', '/landing-page/tour/yuki.vrm.gz'
	]);
	expect(requests.filter(url => url.startsWith('/api/') || url.endsWith('.mp4'))).toEqual([]);
	expect(new Set(requests).size).toBe(requests.length);
	expect(errors).toEqual([]);
});

test('data saver waits for an explicit play before downloading 3D or video', async ({ page }) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
	});
	const media: string[] = [];
	page.on('request', req => {
		const path = new URL(req.url()).pathname;
		if (/\.(vrma?\.gz|mp4)$/.test(path)) media.push(path);
	});
	await page.goto('/', { waitUntil: 'networkidle' });
	const play = tour(page).getByRole('button', { name: 'Play animations' });
	await expect(play).toBeVisible();
	await page.locator('.tour-preview').click();
	const panel = page.getByRole('dialog', { name: 'Features' });
	await expect(panel.locator('video')).toHaveCount(2);
	await expect(panel.locator('.hero-toggle')).toHaveAccessibleName(/play/i);
	await panel.getByRole('button', { name: 'Close features' }).click();
	expect(media).toEqual([]);
	await play.click();
	await expect(tour(page).locator('.portrait.live')).toHaveCount(1, { timeout: 20_000 });
	expect(media).toContain('/landing-page/tour/tsuki.vrm.gz');
});

test('reduced motion leaves the models and animations unloaded until requested', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const models: string[] = [];
	page.on('request', (req) => { if (/\.vrm/.test(req.url())) models.push(req.url()); });
	await page.goto('/', { waitUntil: 'networkidle' });
	await tour(page).getByRole('button', { name: 'Momo', exact: true }).click();
	await expect(tour(page).getByRole('img', { name: 'Momo, a 3D companion' })).toBeVisible();
	await tour(page).getByRole('link', { name: 'moves' }).click();
	const still = tour(page).locator('.portrait img');
	await tour(page).getByRole('button', { name: 'Wink' }).click();
	await expect(still).toHaveAttribute('src', /momo-wink\.webp$/);
	await page.keyboard.press('ArrowDown');
	await expect(tour(page)).toHaveAttribute('data-scene', 'expression');
	await tour(page).getByRole('button', { name: 'Sad' }).click();
	await expect(still).toHaveAttribute('src', /momo-sad\.webp$/);
	await page.keyboard.press('PageDown');
	await tour(page).getByRole('button', { name: 'Café' }).click();
	await expect(tour(page).getByRole('status')).toContainText('station');
	await goTo(page, 'Photo mode');
	await expect(tour(page).locator('.tour-paper')).toContainText('Our usual table');
	await tour(page).getByRole('button', { name: 'Take a photo' }).click();
	await expect(tour(page).getByRole('img', { name: 'A postcard of Momo' })).toBeVisible();
	await goTo(page, 'Desktop');
	const laptop = tour(page).locator('.portrait img');
	await expect(laptop).toHaveAttribute('src', /momo-desktop\.webp$/);
	await tour(page).getByRole('button', { name: 'Hide companion' }).click();
	await expect(laptop).toHaveAttribute('src', /desktop-empty\.webp$/);
	await tour(page).getByRole('button', { name: 'Show companion' }).click();
	await expect(laptop).toHaveAttribute('src', /momo-desktop\.webp$/);
	expect(models).toEqual([]);
});

test('blocked WebGL uses the still tour without loading a model', async ({ page }) => {
	await page.addInitScript(() => {
		const context = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = new Proxy(context, {
			apply(target, canvas, args) {
				if (args[0] === 'webgl2') throw new Error('WebGL disabled');
				return Reflect.apply(target, canvas, args);
			}
		});
	});
	const media: string[] = [];
	page.on('request', req => { if (/\.vrma?\.gz$/.test(req.url())) media.push(req.url()); });
	await page.goto('/', { waitUntil: 'networkidle' });
	await expect(tour(page).getByText(/showing a still portrait/i)).toBeAttached();
	await goTo(page, 'Expressions');
	await expect(tour(page).locator('.portrait img')).toHaveAttribute('src', /tsuki-happy\.webp$/);
	expect(media).toEqual([]);
});

test('a failed model request still leaves a working tour and download link', async ({ page }) => {
	await page.route('**/tour/*.vrm.gz', (route) => route.abort());
	await page.goto('/');
	await expect(tour(page).getByText(/showing a still portrait/i)).toBeAttached({ timeout: 15_000 });
	await expect(tour(page).getByRole('img', { name: 'Tsuki, a 3D companion' })).toBeVisible();
	await goTo(page, 'Download');
	await expect(tour(page).getByRole('link', { name: 'Download', exact: true })).toHaveAttribute('href', '/download');
	await goTo(page, 'Memory');
	await expect(tour(page).getByRole('button', { name: 'Stargazing' })).toHaveAttribute('aria-pressed', 'true');
});

test('scrolling alone visits seven full windows in both directions', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 667 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/', { waitUntil: 'networkidle' });
	const chapters = tour(page).locator('.tour-scene');
	await expect(chapters).toHaveCount(7);
	await expect.poll(() => page.evaluate(() => Math.abs(document.documentElement.scrollHeight - innerHeight * 7))).toBeLessThan(2);
	for (const i of [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 0]) {
		await page.evaluate((index) => window.scrollTo({ top: window.innerHeight * index, behavior: 'instant' }), i);
		await expect(tour(page)).toHaveAttribute('data-chapter', String(i));
		await expect(chapters.nth(i).getByRole('heading')).toBeInViewport();
		await expect(storyNav(page).getByRole('button').nth(i)).toHaveAttribute('aria-current', 'step');
	}
});

test('rotating a phone keeps the active chapter and its controls in place', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/', { waitUntil: 'networkidle' });
	await goTo(page, 'Desktop');
	await tour(page).getByRole('button', { name: 'Hide companion' }).click();
	for (const [width, height] of [[844, 390], [844, 310], [390, 844], [390, 664]]) {
		await page.setViewportSize({ width, height });
		await expect.poll(() => page.locator('#desktop').evaluate((el) => Math.abs(el.getBoundingClientRect().top))).toBeLessThan(2);
		await expect(tour(page)).toHaveAttribute('data-scene', 'desktop');
		await expect(tour(page).getByRole('button', { name: 'Show companion' })).toBeInViewport();
	}
});

test('a vertical swipe moves one chapter and leaves taps, pinches and edge gestures alone', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 740 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/', { waitUntil: 'networkidle' });
	const screen = tour(page).locator('.arrived .tour-screen');
	async function drag(distances: number[], x = 180, fingers = 1) {
		return screen.evaluate((el, { distances, x, fingers }) => {
			// Playwright's touchscreen supports taps only. Keep the touch target
			// fixed throughout the drag, including after its chapter changes.
			function send(type: string, distance: number) {
				const points = Array.from({ length: fingers }, (_, i) => ({ clientX: x + i * 30, clientY: 420 - distance }));
				const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
					touches: type === 'touchend' ? [] : points, changedTouches: points
				});
				el.dispatchEvent(event);
				return event.defaultPrevented;
			}
			send('touchstart', 0);
			const handled = distances.map((dy) => send('touchmove', dy));
			send('touchend', distances[distances.length - 1]);
			return handled;
		}, { distances, x, fingers });
	}
	expect(await drag([2])).toEqual([false]);
	expect(await drag([100], 5)).toEqual([false]);
	expect(await drag([100], 160, 2)).toEqual([false]);
	await expect(tour(page)).toHaveAttribute('data-scene', 'meet');
	expect(await drag([10, 100, 180, 300])).toEqual([true, true, true, true]);
	await expect(tour(page)).toHaveAttribute('data-scene', 'motion');
	await drag([6, 25]);
	await expect(tour(page)).toHaveAttribute('data-scene', 'expression');
	await drag([-20, -130, -230]);
	await expect(tour(page)).toHaveAttribute('data-scene', 'motion');
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(740);
});

test('a mouse notch advances one scene and a long wheel gesture cannot skip a scene', async ({ page, isMobile }) => {
	test.skip(isMobile, 'Uses a desktop mouse');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/', { waitUntil: 'networkidle' });
	await page.mouse.move(600, 350);
	await page.mouse.wheel(0, 120);
	await expect(tour(page)).toHaveAttribute('data-scene', 'motion');
	await page.mouse.wheel(0, -2200);
	await expect(tour(page)).toHaveAttribute('data-scene', 'meet');
	await page.mouse.wheel(0, 2200);
	await expect(tour(page)).toHaveAttribute('data-scene', 'motion');
	await expect.poll(() => page.evaluate(() => scrollY / innerHeight)).toBe(1);
});

test('the desktop overlay and feature list preserve your place', async ({ page }) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	const story = tour(page);
	await goTo(page, 'Desktop');
	const canvas = story.locator('.portrait.live canvas');
	await expect(canvas).toHaveCSS('opacity', '1', { timeout: 20_000 });
	await story.getByRole('button', { name: 'Hide companion' }).click();
	await expect(canvas).toHaveCSS('opacity', '1');
	await story.getByRole('button', { name: 'Show companion' }).click();
	await expect(story.getByRole('button', { name: 'Hide companion' })).toBeVisible();
	await page.keyboard.press('Control+Shift+u');
	await expect(story.getByRole('button', { name: 'Show companion' })).toBeVisible();
	await story.getByRole('button', { name: 'See more features' }).click();
	const details = page.getByRole('dialog', { name: 'Features' });
	await expect(details).toBeVisible();
	await details.getByRole('button', { name: 'Close features' }).click();
	await expect(details).toBeHidden();
	await expect(story).toHaveAttribute('data-chapter', '5');
	await goTo(page, 'Download');
	await story.getByRole('button', { name: 'Back to the start' }).click();
	await expect(story).toHaveAttribute('data-chapter', '0');
	await expect(story.getByRole('heading', { level: 1 })).toBeInViewport();
});

test('keyboard users can skip straight to download', async ({ page }) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	const link = tour(page).getByRole('link', { name: 'Skip the tour' });
	await link.focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('#get-utsuwa .site-h2')).toBeInViewport();
	await expect(tour(page)).toHaveAttribute('data-chapter', '6');
});

test('the header switches language in place without changing the app or the tour', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.addInitScript(() => localStorage.setItem('PARAGLIDE_LOCALE', 'ru'));
	await page.goto('/?source=demo', { waitUntil: 'networkidle' });
	await page.getByRole('button', { name: 'Yuki', exact: true }).click();
	await page.getByRole('link', { name: 'remembers you' }).click();
	await expect(page.locator('.tour')).toHaveAttribute('data-scene', 'memory');
	await page.getByRole('button', { name: 'Arcade', exact: true }).click();

	const menu = page.getByRole('banner').locator('.language-trigger');
	for (const [locale, path, label, topic, note] of [
		['ja', '/ja', '言語', 'ゲーセン', '音ゲー'],
		['ru', '/ru', 'Язык', 'Игры', 'ритм-игр'],
		['en', '/', 'Language', 'Arcade', 'rhythm game']
	]) {
		await expect(menu).toBeInViewport();
		await selectOption(page, menu, locale);
		await expect(page.locator('html')).toHaveAttribute('lang', locale);
		await expect(menu).toHaveAccessibleName(label);
		expect(new URL(page.url()).pathname).toBe(path);
		expect(new URL(page.url()).search).toBe('?source=demo');
		await expect(page.locator('.tour')).toHaveAttribute('data-scene', 'memory');
		await expect(page.locator('.tour-picker button[aria-pressed=true]')).toHaveAccessibleName('Yuki');
		await expect(page.locator('#memory button[aria-pressed=true]')).toHaveAccessibleName(topic);
		await expect(page.locator('#memory [role=status]')).toContainText(note);
		await expect.poll(() => page.evaluate(() => scrollY / innerHeight)).toBe(3);
	}
	await page.goBack();
	await expect(menu).toHaveAccessibleName('Язык');
	await expect(page.getByRole('heading', { name: 'Достаточно сказать раз.' })).toBeInViewport();
	expect(await page.evaluate(() => localStorage.getItem('PARAGLIDE_LOCALE'))).toBe('ru');
});

test('every landing URL serves translated HTML and metadata before hydration', async ({ request }) => {
	for (const [path, lang, og, headline] of [
		['/', 'en', 'en_US', 'Give your AI'],
		['/ja', 'ja', 'ja_JP', 'AIに、からだを。'],
		['/ru', 'ru', 'ru_RU', 'Дайте ИИ']
	]) {
		const response = await request.get(path);
		expect(response.status()).toBe(200);
		const html = await response.text();
		const canonical = 'https://utsuwa.ai' + (path === '/' ? '' : path);
		expect(html).toContain(`<html lang="${lang}"`);
		expect(html).toContain(headline);
		expect(html).toContain(`rel="canonical" href="${canonical}"`);
		expect(html).toContain(`property="og:locale" content="${og}"`);
		expect(html).toContain(`"inLanguage":"${lang}"`);
		for (const locale of ['en', 'ja', 'ru', 'x-default']) {
			expect(html).toContain(`hreflang="${locale}"`);
		}
	}
});

test('the Russian hero links and feature panel work on a narrow screen', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 667 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/ru', { waitUntil: 'networkidle' });
	await expect(page.getByRole('banner').getByLabel('Язык')).toBeInViewport();
	await page.getByRole('button', { name: 'Utsuwa в действии' }).click();
	const panel = page.getByRole('dialog', { name: 'Возможности' });
	await expect(panel.getByRole('heading', { name: 'Всегда рядом.' })).toBeVisible();
	await panel.getByRole('button', { name: 'Закрыть список возможностей' }).click();
	await page.getByRole('link', { name: 'реагирует' }).click();
	await expect(page.getByRole('heading', { name: 'Всё видно по лицу.' })).toBeInViewport();
	await expect(page.locator('#expression button[aria-pressed=true]')).toHaveAccessibleName('Радость');
	await page.keyboard.press('End');
	await expect(page.locator('.tour')).toHaveAttribute('data-scene', 'download');
	await page.keyboard.press('Home');
	await expect(page.locator('.tour')).toHaveAttribute('data-scene', 'meet');
});

test('each language fits a small phone without a nested scroll area', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	for (const path of ['/', '/ja', '/ru']) {
		await page.goto(path, { waitUntil: 'networkidle' });
		const menu = page.getByRole('banner').locator('.language-trigger');
		await expect(menu).toBeInViewport();
		const overflow = await page.evaluate(async () => {
			await document.fonts.ready;
			return Array.from(document.querySelectorAll('.tour-screen'))
				.filter(el => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
				.map(el => el.closest('.tour-scene')?.id);
		});
		expect(overflow, path).toEqual([]);
	}
});
