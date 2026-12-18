import { test, expect } from '@playwright/test';
import { create, install, ready, readSave, seed } from './profile-helpers';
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
		expect(original.storage).toBe(schema === 1 ? 'utsuwa.profiles.converted-v1' : 'utsuwa-db');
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
			// Check the untouched snapshot, then restore the previously active persona.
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
			await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 25000 });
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

test('pre-v2 personas open separately without editing the old database or copying credentials', async ({ page }) => {
	await install(page, false, 1);
	await ready(page, 'Tsuki');
	const active = await readSave(page);
	expect(active.turns.map((row: { content: string }) => row.content)).toEqual(['Original private message']);
	expect(active.facts).toHaveLength(1);
	expect(active.sessions).toHaveLength(1);
	expect(active.events).toHaveLength(1);
	await page.getByRole('button', { name: 'Switch to Retained second card' }).click();
	await ready(page, 'Retained second card');
	const other = await readSave(page);
	expect(other.character).toHaveLength(1);
	expect(other.character[0]).toMatchObject({
		id: 77, name: 'Retained second card', systemPrompt: 'Other private prompt',
		completedEvents: ['other-moment'], totalInteractions: 47
	});
	expect(other.facts).toMatchObject([{ id: 12, content: 'Other private fact' }]);
	expect(other.sessions).toMatchObject([{ id: 72, keyTopics: ['other'] }]);
	expect(other.turns).toMatchObject([{ id: 22, sessionId: 72, content: 'Other private message' }]);
	expect(other.events).toMatchObject([{ id: 92, eventId: 'other-moment' }]);
	expect(other.model).toBeNull();
	expect(other.settings).toEqual({});
	expect(other.mcp).toBeNull();
	expect(other.assets.vrm).toEqual({});
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(active);
	const legacy = await page.evaluate(() => new Promise((resolve, reject) => {
		const request = indexedDB.open('utsuwa-db');
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const db = request.result;
			const tx = db.transaction(['characterStates', 'conversationTurns', 'companion']);
			const counts = ['characterStates', 'conversationTurns', 'companion'].map(t => tx.objectStore(t).count());
			tx.oncomplete = () => { db.close(); resolve([db.version, ...counts.map(n => n.result)]); };
		};
	}));
	expect(legacy).toEqual([10, 2, 2, 1]);
});

test('a conflict between a message and its session leaves the legacy database untouched', async ({ page }) => {
	await seed(page, false, 1);
	// Set the device language before the first app visit so we can compare every key.
	await page.evaluate(() => localStorage.setItem('PARAGLIDE_LOCALE', 'en'));
	const snapshot = (introduceConflict = false) => page.evaluate(conflict => new Promise((resolve, reject) => {
		const request = indexedDB.open('utsuwa-db');
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const db = request.result;
			const tx = db.transaction([...db.objectStoreNames], conflict ? 'readwrite' : 'readonly');
			const turns = tx.objectStore('conversationTurns');
			const message = turns.get(22);
			const rows: Record<string, IDBRequest> = {};
			message.onsuccess = () => {
				if (conflict) turns.put({ ...message.result, personaId: 'default' });
				for (const name of db.objectStoreNames) rows[name] = tx.objectStore(name).getAll();
			};
			tx.oncomplete = () => {
				db.close();
				resolve([db.version, ...Object.values(rows).map(row => row.result), { ...localStorage }]);
			};
			tx.onabort = () => reject(tx.error);
		};
	}), introduceConflict);
	const before = await snapshot(true);
	await page.goto('/app/settings/persona');
	await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible({ timeout: 20000 });
	await expect(page.getByLabel('Character name')).toHaveCount(0);
	await expect(page.getByText(/one conversation lists two different companions/)).toBeVisible();
	await expect(page.getByRole('button', { name: /^Switch to/ })).toHaveCount(0);
	expect(await snapshot()).toEqual(before);
});

test('an interrupted pre-v2 conversion hides partial copies and retries without duplicating records', async ({ page }) => {
	await seed(page, false, 1);
	await page.addInitScript(() => {
		const add = IDBObjectStore.prototype.add;
		IDBObjectStore.prototype.add = function (...args: Parameters<typeof add>) {
			if (this.transaction.db.name.startsWith('utsuwa.profile.') &&
				this.name === 'characterStates' && !sessionStorage.getItem('blockedConversion')) {
				sessionStorage.setItem('blockedConversion', '1');
				throw new DOMException('No space', 'QuotaExceededError');
			}
			return add.apply(this, args);
		};
	});
	await page.goto('/app/settings/persona');
	await expect(page.getByText(/couldn't finish separating an older save/)).toBeVisible({ timeout: 20000 });
	await expect(page.getByRole('button')).toHaveCount(1);
	const published = () => page.evaluate(() => new Promise((resolve, reject) => {
		const request = indexedDB.open('utsuwa.profiles.v1');
		request.onerror = () => reject(request.error);
		request.onsuccess = () => {
			const db = request.result;
			const keys = db.transaction('records').objectStore('records').getAllKeys();
			keys.onsuccess = () => { db.close(); resolve(keys.result); };
		};
	}));
	expect(await published()).toEqual(['converting']);
	await page.getByRole('button', { name: 'Try again' }).click();
	await ready(page, 'Tsuki');
	expect(await published()).toEqual(['active', 'mirror']);
	const original = await readSave(page);
	expect(original.turns).toMatchObject([{ id: 21, content: 'Original private message' }]);
	await page.getByRole('button', { name: 'Switch to Retained second card' }).click();
	await ready(page, 'Retained second card');
	const other = await readSave(page);
	expect(other.turns).toMatchObject([{ id: 22, sessionId: 72, content: 'Other private message' }]);
	expect(other.character).toMatchObject([{ id: 77, totalInteractions: 47 }]);
	await page.goto('/app/settings/data');
	await page.getByLabel('Companion to restore').click();
	await page.getByRole('option', { name: /Retained second card/ }).click();
	// Simulate an earlier encrypted header with the same original records
	// but no linked session index. The restore must rebuild the missing links.
	await page.evaluate(async () => {
		const io = '/src/lib/profiles/test-backup-io.ts';
		const codec = '/src/lib/profiles/codec.ts';
		const { testIO } = await import(/* @vite-ignore */ io);
		const { decodeRecord, encodeRecord } = await import(/* @vite-ignore */ codec);
		const read = testIO.read;
		testIO.read = async (id: string, part: number, pending: boolean) => {
			const bytes = await read(id, part, pending);
			if (pending || part !== 0) return bytes;
			const header = decodeRecord(bytes);
			delete header.sessionOwners;
			return encodeRecord(header);
		};
	});
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('button', { name: 'Back up Retained second card copy' })).toBeVisible({ timeout: 25000 });
	const copy = await readSave(page);
	expect(copy.storage).not.toBe(other.storage);
	expect(copy.turns).toEqual(other.turns);
	expect(copy.character).toEqual(other.character);
	expect(copy.sessions).toEqual(other.sessions);
	expect(copy.facts).toEqual(other.facts);
	expect(copy.model).toBeNull();
	expect(copy.settings).toEqual({});
	expect(copy.mcp).toBeNull();
	expect(copy.assets).toEqual(other.assets);
});
