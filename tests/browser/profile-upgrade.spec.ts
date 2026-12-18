import { test, expect } from '@playwright/test';
import { create, install, ready, readSave } from './profile-helpers';
import { waitForHydration } from './helpers';

test('released saves open in place and retain their files, ids, settings and memories', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	expect(original.storage).toEqual('utsuwa-db');
	expect(original.character[0]).toMatchObject({ id: 13, totalInteractions: 1234, name: 'Tsuki' });
	expect(original.reminders[0].sessionId).toEqual(original.sessions[0].id);
	expect(original.assets.vrm['model-blob-custom-fixture']).toHaveLength(32);
	expect(original.assets.vrm['active-model-id']).toBe('custom-fixture');
	expect(original.settings.providerConfigs.openai.apiKey).toEqual('fixture-only');
	await page.reload();
	await waitForHydration(page, false);
	expect(await readSave(page)).toEqual(original);
});

test('a completely fresh installation can add a companion without overwriting its first one', async ({ page }) => {
	await page.addInitScript(() => Object.assign(window, { __utsuwaE2eProfiles: 'solo', __utsuwaE2eNoAvatar: true }));
	await page.goto('/app/settings/persona');
	await waitForHydration(page, false);
	await page.getByLabel('Character name').fill('Original');
	await page.getByLabel('Character name').blur();
	await ready(page, 'Original');
	await create(page, 'Next', null);
	await ready(page, 'Next');
	await page.reload();
	await ready(page, 'Next');
	await page.getByRole('button', { name: 'Switch to Original' }).click();
	await ready(page, 'Original');
	const first = await readSave(page);
	expect(first.character).toHaveLength(1);
	expect(first.character[0].name).toBe('Original');
	expect(first.storage).toBe('utsuwa-db');
});

for (const schema of [1, 2, 3, 4, 5]) {
	test('opening a schema ' + schema + ' save preserves prior records and files', async ({ page }) => {
		await install(page, false, schema);
		await ready(page, 'Tsuki');
		const original = await readSave(page);
		expect(original.storage).toBe('utsuwa-db');
		expect(original.character).toHaveLength(1);
		expect(original.character[0]).toMatchObject({ id: 13, name: 'Tsuki', totalInteractions: 1234 });
		expect(original.facts[0].id).toBe(11);
		expect(original.turns[0].sessionId).toEqual(original.sessions[0].id);
		expect(original.assets.vrm['model-blob-custom-fixture']).toHaveLength(32);
		if (schema < 4) expect(original.reminders).toEqual([]);
		else {
			expect(original.reminders).toHaveLength(1);
			expect(original.reminders[0]).toMatchObject({ id: 31, sessionId: 71, executed: 0, content: 'Original reminder' });
		}
		await page.reload();
		await ready(page, 'Tsuki');
		expect(await readSave(page)).toEqual(original);
		if (schema === 1) {
			// The old single-persona migration discards the other states.
			// Check the untouched snapshot, then open it as a separate copy.
			expect(await page.evaluate(async () => {
				const backup = '/src/lib/profiles/backup.ts';
				const io = '/src/lib/profiles/test-backup-io.ts';
				const codec = '/src/lib/profiles/codec.ts';
				const { listBackups } = await import(/* @vite-ignore */ backup);
				const { testIO } = await import(/* @vite-ignore */ io);
				const { decodeRecord } = await import(/* @vite-ignore */ codec);
				const [old] = (await listBackups()).backups;
				const data = async (table: string) => {
					const part = old.entries.find((e: { table: string }) => e.table === table).range.first;
					return decodeRecord(await testIO.read(old.id, part, false));
				};
				return {
					legacy: old.legacy, names: (await data('characterStates')).map((c: { name: string }) => c.name),
					other: (await data('companion'))[0].content,
					card: JSON.parse(localStorage.getItem('utsuwa-persona-cards')!).other.name
				};
			})).toEqual({ legacy: true, names: ['Tsuki', 'Retained legacy state'], other: 'Old companion record', card: 'Retained second card' });
			await page.goto('/app/settings/data');
			await page.getByRole('button', { name: 'Restore as new companion' }).click();
			await expect(page.getByRole('button', { name: 'Back up Original companion copy' })).toBeVisible({ timeout: 25000 });
			const restored = await readSave(page);
			expect(restored.character[0].name).toBe('Tsuki');
			expect(restored.facts).toEqual(original.facts);
			expect(restored.turns).toEqual(original.turns);
			expect(restored.assets).toEqual(original.assets);
		}
	});
}

test('unreadable settings before the first profile leave all original bytes in place', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await page.evaluate(() => localStorage.setItem('utsuwa-module-consciousness', '{"broken'));
	await page.reload();
	await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible();
	await expect(page.getByLabel('Character name')).toHaveCount(0);
	await page.getByRole('button', { name: 'Start a separate companion' }).click();
	await ready(page, 'Utsuwa');
	expect((await readSave(page)).settings).toEqual({});
	expect(await page.evaluate(() => localStorage.getItem('utsuwa-module-consciousness'))).toBe('{"broken');
	await page.evaluate(raw => localStorage.setItem('utsuwa-module-consciousness', raw), before.model);
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
});
