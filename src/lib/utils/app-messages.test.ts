import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

function readJson(path: string) {
	return JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url), 'utf8'));
}

const { baseLocale, locales } = readJson('project.inlang/settings.json') as {
	baseLocale: string;
	locales: string[];
};
const base = readJson('messages/' + baseLocale + '.json') as Record<string, string>;
const placeholders = (text: string) => [...text.matchAll(/\{\s*(\w+)\s*\}/g)].map(match => match[1]).sort();

// The public site supports fewer locales. The app and overlay share every app_* message.
for (const locale of locales) {
	test('all app messages and placeholders are present in ' + locale, () => {
		const messages = readJson('messages/' + locale + '.json');
		for (const [key, value] of Object.entries(base)) {
			if (!key.startsWith('app_')) continue;
			const translated = messages[key];
			assert.ok(typeof translated === 'string' && translated.trim(), locale + ' is missing ' + key);
			assert.deepEqual(placeholders(translated), placeholders(value), locale + ' has different placeholders in ' + key);
		}
	});
}
