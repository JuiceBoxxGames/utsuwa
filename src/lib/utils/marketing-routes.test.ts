import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { moods } from '../components/marketing/tour/motion.ts';
import { isMarketingRoute, landingLocales } from './marketing-routes.ts';

const marketing = ['/', '/ja', '/ru', '/blog', '/blog/', '/blog/moving-to-agpl', '/download', '/privacy', '/terms'];

test('marketing pages are recognized on the apex, previews, and local dev', () => {
	for (const host of ['utsuwa.ai', 'utsuwa-git-branch.vercel.app', 'localhost']) {
		for (const path of marketing) {
			assert.equal(isMarketingRoute(host, path), true, `${host}${path}`);
		}
	}
});

test('the app, docs, and overlay are not marketing pages', () => {
	for (const path of ['/app', '/app/settings/display', '/docs', '/docs/getting-started', '/overlay']) {
		assert.equal(isMarketingRoute('localhost', path), false, path);
	}
});

test('docs and app subdomains serve their own section at the root', () => {
	assert.equal(isMarketingRoute('app.utsuwa.ai', '/'), false);
	assert.equal(isMarketingRoute('docs.utsuwa.ai', '/'), false);
	assert.equal(isMarketingRoute('docs.utsuwa.ai', '/blog'), false);
	assert.equal(isMarketingRoute('app.utsuwa.ai', '/ru'), false);
});

test('lookalike paths are not treated as marketing pages', () => {
	assert.equal(isMarketingRoute('localhost', '/blogroll'), false);
	assert.equal(isMarketingRoute('localhost', '/downloads'), false);
	assert.equal(isMarketingRoute('localhost', '/japan'), false);
	assert.equal(isMarketingRoute('localhost', '/rules'), false);
});

test('every app language has landing copy with the same message slots', () => {
	const { locales, baseLocale } = JSON.parse(readFileSync('project.inlang/settings.json', 'utf8'));
	assert.deepEqual(Object.keys(landingLocales).sort(), [...locales].sort());
	const catalog = (locale: string) => JSON.parse(readFileSync(`messages/${locale}.json`, 'utf8')) as Record<string, string>;
	const base = catalog(baseLocale);
	const keys = Object.keys(base).filter(key => key !== '$schema' && !key.startsWith('app_'));
	keys.push(...moods.map(mood => 'app_state_mood_' + mood));
	const slots = (text: string) => (text.match(/\{[^}]+\}/g) ?? []).sort();
	for (const locale of locales) {
		const translated = catalog(locale);
		for (const key of keys) {
			assert.ok(translated[key]?.trim(), `${locale} is missing ${key}`);
			assert.deepEqual(slots(translated[key]), slots(base[key]), `${locale}.${key}`);
		}
	}
});
