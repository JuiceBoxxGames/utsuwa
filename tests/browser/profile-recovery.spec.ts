import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { create, install, ready, readSave } from './profile-helpers';
import { waitForHydration } from './helpers';

test('recovery restores all data and files under a new id without changing the original', async ({ page }) => {
	test.setTimeout(90_000);
	await install(page);
	const original = await readSave(page);
	await create(page, 'Nori');
	await ready(page, 'Nori');
	await page.goto('/app/settings/data');
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 25000 });
	const restored = await readSave(page);
	expect(restored.storage).not.toEqual(original.storage);
	expect({ ...restored, storage: original.storage }).toEqual(original);
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Switch to Tsuki', exact: true }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
});

test('a failing backup leaves the original usable, preserves setup and allows retry', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await page.evaluate(async () => {
		const path = '/src/lib/profiles/test-backup-io.ts';
		const { testIO } = await import(/* @vite-ignore */ path);
		const original = testIO.write;
		testIO.write = async () => {
			testIO.write = original;
			throw new DOMException('disk full', 'QuotaExceededError');
		};
	});
	await create(page, 'Retry me');
	await expect(page.getByRole('alert')).toContainText("Couldn't verify the backup");
	expect(await readSave(page)).toEqual(before);
	await expect(page.getByLabel('Profile name')).toHaveValue('Retry me');
	await page.getByRole('button', { name: 'Create and switch' }).click();
	await ready(page, 'Retry me');
});

test('a known missing save opens recovery, never first-run or an empty replacement', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await create(page, 'Bad data');
	await ready(page, 'Bad data');
	await page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const { db } = await import(/* @vite-ignore */ path);
		await db.characterStates.clear();
	});
	await page.reload();
	await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible();
	await page.getByRole('button', { name: 'Open Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
	await page.getByRole('button', { name: 'Switch to Bad data' }).click();
	await expect(page.getByRole('alert')).toContainText("couldn't be opened");
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
});

test('reset requires a name and is limited to the selected companion', async ({ page }) => {
	await install(page);
	const before = await readSave(page);
	await create(page, 'Clear me', true);
	await ready(page, 'Clear me');
	await page.goto('/app/settings/data');
	await page.getByRole('button', { name: 'Reset Clear me' }).click();
	await page.getByLabel('Profile name').fill('Tsuki');
	await expect(page.getByRole('button', { name: 'Reset Clear me' })).toBeDisabled();
	await page.getByLabel('Profile name').fill('Clear me');
	await page.getByRole('button', { name: 'Reset Clear me' }).click();
	await expect(page.getByRole('button', { name: 'Restore as new companion' })).toHaveCount(2, { timeout: 20000 });
	expect((await readSave(page)).settings).toEqual({});
	expect(await page.evaluate(() => localStorage.getItem('utsuwa-overlay-locked'))).toBe('true');
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
});

test('one bad backup part cannot overwrite an existing profile', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await create(page, 'Nori');
	await ready(page, 'Nori');
	const b = await readSave(page);
	await page.goto('/app/settings/data');
	await waitForHydration(page, false);
	await page.evaluate(async () => {
		const path = '/src/lib/profiles/test-backup-io.ts';
		const { testIO } = await import(/* @vite-ignore */ path);
		const read = testIO.read;
		testIO.read = (id: string, part: number, pending: boolean) => {
			if (part === 1) return new Uint8Array();
			return read(id, part, pending);
		};
	});
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('alert')).toBeVisible();
	expect(await readSave(page)).toEqual(b);
	await page.goto('/app/settings/persona');
	await expect(page.locator('.companion')).toHaveCount(2);
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
});

test('closing the initiating document during creation returns to the last committed companion', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await page.evaluate(async () => {
		const path = '/src/lib/profiles/test-backup-io.ts';
		const { testIO } = await import(/* @vite-ignore */ path);
		testIO.finish = () => {
			document.documentElement.setAttribute('data-snapshot-pending', '');
			return new Promise(() => {});
		};
	});
	await create(page, 'Interrupt');
	await page.locator('[data-snapshot-pending]').waitFor({ state: 'attached', timeout: 15000 });
	await page.reload();
	await ready(page, 'Tsuki');
	await expect(page.locator('.companion')).toHaveCount(1);
	expect(await readSave(page)).toEqual(original);
});

test('an interrupted reset boots into recovery and its verified backup still restores', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await page.goto('/app/settings/data');
	await waitForHydration(page, false);
	await page.evaluate(() => {
		const clear = IDBObjectStore.prototype.clear;
		IDBObjectStore.prototype.clear = function () {
			if (this.name === 'models') throw new DOMException('storage disconnected', 'UnknownError');
			return clear.call(this);
		};
	});
	await page.getByRole('button', { name: 'Reset Tsuki' }).click();
	await page.getByLabel('Profile name').fill('Tsuki');
	await page.getByRole('button', { name: 'Reset Tsuki' }).click();
	await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible({ timeout: 15000 });
	await page.reload();
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 15000 });
	const restored = await readSave(page);
	expect(restored.storage).not.toBe(original.storage);
	expect({ ...restored, storage: original.storage }).toEqual(original);
});

test('damage to one catalog row uses its mirror, damage to both requires an explicit choice', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await create(page, 'Mirror');
	await ready(page, 'Mirror');
	const second = await readSave(page);
	const damage = (key: string) => page.evaluate(async key => {
		await new Promise<void>((resolve, reject) => {
			const request = indexedDB.open('utsuwa.profiles.v1');
			request.onsuccess = () => {
				const db = request.result;
				const tx = db.transaction('records', 'readwrite');
				tx.objectStore('records').put({ wrong: true }, key);
				tx.oncomplete = () => { db.close(); resolve(); };
				tx.onerror = () => reject(tx.error);
			};
			request.onerror = () => reject(request.error);
		});
	}, key);
	await damage('active');
	await page.reload();
	await ready(page, 'Mirror');
	expect(await readSave(page)).toEqual(second);
	await damage('mirror');
	await page.reload();
	await expect(page.getByRole('heading', { name: "Couldn't open this companion" })).toBeVisible();
	await page.getByRole('button', { name: 'Open Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
	await page.getByRole('button', { name: 'Switch to Mirror' }).click();
	await ready(page, 'Mirror');
	expect(await readSave(page)).toEqual(second);
});

async function portableSave(page: Page) {
	await page.goto('/app/settings/data');
	await waitForHydration(page, false);
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'Download Save File' }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/^utsuwa-save-[\dZT-]+-[a-f\d]+\.json$/);
	const json = readFileSync(await download.path(), 'utf8');
	for (const secret of ['fixture-only', 'never-share', 'Private MCP', 'private-key', 'Original reminder', 'custom-fixture']) {
		expect(json).not.toContain(secret);
	}
	return JSON.parse(json);
}

async function openImport(page: Page, value: unknown) {
	await page.getByLabel('Import save file').setInputFiles({
		name: 'import.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value))
	});
}

test('JSON export and default import keep credentials out and restore dates and linked sessions in a fresh companion', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	const value = await portableSave(page);
	expect(value.data.character.name).toBe('Tsuki');
	expect(value.data.facts[0].embedding).toBeUndefined();
	await openImport(page, { ...value, version: '9.0' });
	await expect(page.getByText('Invalid save file format')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
	await openImport(page, value);
	await expect(page.locator('input[value="new"]')).toBeChecked();
	await page.getByRole('button', { name: 'Import', exact: true }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki 2' })).toBeVisible({ timeout: 25000 });
	const imported = await readSave(page);
	expect(imported.storage).not.toEqual(original.storage);
	expect(imported.character[0].name).toEqual('Tsuki');
	expect(imported.settings).toEqual({});
	expect(imported.mcp).toBeNull();
	expect(imported.model).toBeNull();
	expect(imported.reminders).toEqual([]);
	expect(imported.assets.vrm['model-blob-custom-fixture']).toBeUndefined();
	expect(imported.facts[0].content).toBe(original.facts[0].content);
	expect(imported.turns[0].sessionId).toBe(imported.sessions[0].id);
	expect(imported.turns[0].sessionId).not.toBe(original.sessions[0].id);
	expect(await page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const { db } = await import(/* @vite-ignore */ path);
		return (await db.sessions.toArray())[0].startedAt instanceof Date &&
			(await db.conversationTurns.toArray())[0].createdAt instanceof Date;
	})).toBe(true);
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Switch to Tsuki', exact: true }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
});

test('a named merge keeps the persona, replace drops old reminders and the verified backup can reverse both', async ({ page }) => {
	test.setTimeout(90_000);
	await install(page);
	const original = await readSave(page);
	const value = await portableSave(page);
	value.data.character.name = 'Imported';
	value.data.facts[0].content = 'New fact';
	for (const [index, mode] of ['merge', 'replace'].entries()) {
		await openImport(page, value);
		await page.evaluate(async () => {
			const path = '/src/lib/stores/chat-draft.svelte.ts';
			(await import(/* @vite-ignore */ path)).chatDraftStore.draft = 'Authored before the import';
		});
		await page.locator('input[value="' + mode + '"]').check();
		const submit = page.getByRole('button', { name: 'Import', exact: true });
		await page.locator('.target-name input').fill('Imported');
		await expect(submit).toBeDisabled();
		await page.locator('.target-name input').fill('Tsuki');
		await submit.click();
		await expect(page.getByRole('button', { name: 'Restore as new companion' })).toHaveCount(index + 1, { timeout: 30000 });
		const changed = await readSave(page);
		const draft = await page.evaluate(async () => {
			const path = '/src/lib/stores/chat-draft.svelte.ts';
			return (await import(/* @vite-ignore */ path)).chatDraftStore.draft;
		});
		expect(draft).toEqual(mode === 'merge' ? 'Authored before the import' : '');
		expect(changed.storage).toEqual(original.storage);
		expect(changed.settings).toEqual(original.settings);
		expect(changed.mcp).toEqual(original.mcp);
		expect(changed.assets).toEqual(original.assets);
		expect(changed.turns).toHaveLength(1);
		expect(changed.sessions).toHaveLength(1);
		expect(changed.turns[0].sessionId).toBe(changed.sessions[0].id);
		if (mode === 'merge') {
			expect(changed.character[0].name).toBe('Tsuki');
			expect(changed.reminders).toEqual(original.reminders);
			expect(changed.facts).toHaveLength(2);
		} else {
			expect(changed.character[0].name).toBe('Imported');
			expect(changed.reminders).toEqual([]);
			expect(changed.facts).toHaveLength(1);
		}
	}
	await page.getByRole('button', { name: 'Restore as new companion' }).last().click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 25000 });
	const restored = await readSave(page);
	expect({ ...restored, storage: original.storage }).toEqual(original);
});

test('deleting an archive needs its exact name and remains retryable if a file store fails', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await create(page, 'Erase me', true);
	await ready(page, 'Erase me');
	const prefix = (await readSave(page)).storage.slice(0, -'utsuwa-db'.length);
	const locations = await page.evaluate(async () => {
		const path = '/src/lib/db/storage-inventory.ts';
		const { STORAGE_INVENTORY: names } = await import(/* @vite-ignore */ path);
		const store = '/src/lib/stores/settings.svelte.ts';
		const { settingsStore } = await import(/* @vite-ignore */ store);
		settingsStore.setProviderConfig('openai', { apiKey: 'changed-only-in-secondary' });
		localStorage.setItem(names.localStorage.mcp, '[]');
		localStorage.setItem(names.localStorageModulePrefix + 'consciousness', '{"enabled":false}');
		const looks = '/src/lib/services/storage/looks.ts';
		const { lookFiles } = await import(/* @vite-ignore */ looks);
		const files = lookFiles(names);
		await files.save('look-file', new Blob(['a wardrobe file']), 'preview');
		await files.assets.setItem('model-blob-secondary', new Blob(['local model']));
		return { dir: names.lookDirectory, draft: names.sessionDraft };
	});
	expect((await readSave(page)).settings.providerConfigs.openai.apiKey).toBe('changed-only-in-secondary');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
	await page.getByRole('button', { name: 'Manage Erase me' }).click();
	await page.getByRole('button', { name: 'Archive' }).click();
	const archived = page.getByText('Archived companions', { exact: false });
	await archived.click();
	const remove = page.getByRole('button', { name: 'Delete Erase me?' });
	await remove.click();
	const confirm = page.getByRole('button', { name: 'Delete', exact: true });
	await page.getByLabel('Profile name').fill('Tsuki');
	await expect(confirm).toBeDisabled();
	await page.getByLabel('Profile name').fill('Erase me');
	await page.evaluate(({ prefix, draft }) => {
		sessionStorage.setItem(draft, 'secondary only');
		const remove = IDBFactory.prototype.deleteDatabase;
		IDBFactory.prototype.deleteDatabase = function (name) {
			if (name === prefix + 'utsuwa-db') throw new DOMException('unavailable', 'UnknownError');
			return remove.call(this, name);
		};
	}, { prefix, draft: locations.draft });
	await confirm.click();
	await expect(page.getByRole('alert')).toContainText('Deletion is incomplete');
	await page.reload();
	await ready(page, 'Tsuki');
	await archived.click();
	await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0);
	await remove.click();
	await page.getByLabel('Profile name').fill('Erase me');
	await confirm.click();
	await expect(archived).toHaveCount(0);
	await page.reload();
	await ready(page, 'Tsuki');
	await expect(page.locator('.companion')).toHaveCount(1);
	expect(await readSave(page)).toEqual(original);
	const leftovers = await page.evaluate(async ({ prefix, dir, draft }) => {
		const keys = Object.keys(localStorage).filter(key => key.startsWith(prefix));
		const db = (await indexedDB.databases()).filter(({ name }) => name?.startsWith(prefix));
		let folder = false;
		try {
			const root = await navigator.storage.getDirectory();
			folder = !!(await root.getDirectoryHandle(dir));
		} catch { /* A missing directory or webview with no OPFS support. */ }
		return { keys, db, folder, draft: sessionStorage.getItem(draft) };
	}, { prefix, ...locations });
	expect(leftovers).toEqual({ keys: [], db: [], folder: false, draft: null });
});

test('device shortcuts and both backups survive resetting the original, which cannot be deleted', async ({ page }) => {
	await install(page);
	await create(page, 'Other');
	await ready(page, 'Other');
	await page.getByRole('button', { name: 'Manage Tsuki' }).click();
	await page.getByRole('button', { name: 'Archive' }).click();
	await page.getByText('Archived companions', { exact: false }).click();
	await expect(page.getByRole('button', { name: 'Delete Tsuki?' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Restore', exact: true }).click();
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	await page.goto('/app/settings/data');
	await page.getByRole('button', { name: 'Reset Tsuki' }).click();
	await page.getByLabel('Profile name').fill('Tsuki');
	await page.getByRole('button', { name: 'Reset Tsuki' }).click();
	await expect(page.getByRole('button', { name: 'Restore as new companion' })).toHaveCount(2, { timeout: 20000 });
	expect((await readSave(page)).settings).toEqual({});
	const data = await page.evaluate(async () => {
		const path = '/src/lib/stores/settings.svelte.ts';
		const { settingsStore } = await import(/* @vite-ignore */ path);
		return { key: settingsStore.hotkeys.focusChat, shared: localStorage.getItem('utsuwa.device.hotkeys') };
	});
	expect(data.key).toBe('Ctrl+Shift+B');
	expect(data.shared).not.toContain('fixture-only');
});

test('a recovery copy holds pending reminders and requires new MCP approvals without changing the source', async ({ page }) => {
	await install(page);
	await page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const { db } = await import(/* @vite-ignore */ path);
		localStorage.setItem('utsuwa-mcp-v1', JSON.stringify([{
			id: 'offline', name: 'Offline fixture', url: 'https://example.invalid/',
			transport: 'http', enabled: true, askBeforeRun: false
		}]));
		await db.reminders.add({
			id: 32, content: 'Old task', sessionId: 71, triggerAt: new Date(Date.now() - 10_000), executed: 0, createdAt: new Date()
		});
	});
	const before = await readSave(page);
	await page.goto('/app/settings/data');
	await page.getByRole('button', { name: 'Back up Tsuki' }).click();
	await expect(page.getByRole('status')).toContainText('Backup verified.');
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 25000 });
	const copy = await readSave(page);
	expect(copy.reminders).toEqual(before.reminders);
	expect(JSON.parse(copy.mcp)[0]).toMatchObject({ id: 'offline', enabled: false, askBeforeRun: true });
	await expect(page.getByText('Old task', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Resume', exact: true })).toHaveCount(1);
	await page.goto('/app');
	await waitForHydration(page, false);
	await page.evaluate(async () => {
		const path = '/src/lib/stores/reminders.svelte.ts';
		const { reminderStore } = await import(/* @vite-ignore */ path);
		await reminderStore.addReminder('New independent task', new Date(Date.now() + 60_000), 71);
		if (reminderStore.currentPoll) await reminderStore.currentPoll;
		if (reminderStore.upcoming.length !== 1 || reminderStore.upcoming[0].content !== 'New independent task') {
			throw new Error('A restored reminder became active without review');
		}
	});
	expect((await readSave(page)).reminders.slice(0, 2)).toEqual(before.reminders);
	await page.goto('/app/settings/data');
	await page.getByRole('button', { name: 'Resume', exact: true }).click();
	await expect(page.getByText('Original reminder', { exact: true })).toHaveCount(0);
	await page.locator('.setting-row').filter({ hasText: 'Old task' }).getByRole('button', { name: 'Delete' }).click();
	await expect(page.getByText('Old task', { exact: true })).toHaveCount(0);
	await page.goto('/app');
	await waitForHydration(page, false);
	await expect.poll(() => page.evaluate(async () => {
		const path = '/src/lib/stores/reminders.svelte.ts';
		const { reminderStore } = await import(/* @vite-ignore */ path);
		return reminderStore.upcoming.map((r: { content: string }) => r.content);
	})).toEqual(['New independent task', 'Original reminder']);
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Switch to Tsuki', exact: true }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(before);
});

test('a paginated backup preserves hundreds of linked records, sparse IDs and long Unicode content', async ({ page }) => {
	test.setTimeout(90000);
	await install(page);
	await page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const { db } = await import(/* @vite-ignore */ path);
		const records = Array.from({ length: 521 }, (_, index) => ({
			id: 100 + index * 3, sessionId: 71, role: index % 2 ? 'assistant' : 'user',
			content: index === 0 ? '雪'.repeat(360_000) : 'Message ' + index,
			createdAt: new Date(1700000000000 + index)
		}));
		await db.conversationTurns.bulkAdd(records);
	});
	const fingerprint = () => page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const { db } = await import(/* @vite-ignore */ path);
		const rows = await db.conversationTurns.toArray();
		const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rows)));
		return { count: rows.length, hash: Array.from(new Uint8Array(hash)),
			dates: rows.every((r: { createdAt: Date }) => r.createdAt instanceof Date) };
	});
	const before = await fingerprint();
	expect(before).toMatchObject({ count: 522, dates: true });
	await create(page, 'Backup test');
	await ready(page, 'Backup test');
	await page.goto('/app/settings/data');
	await page.getByRole('button', { name: 'Restore as new companion' }).click();
	await expect(page.getByRole('button', { name: 'Back up Tsuki copy' })).toBeVisible({ timeout: 25000 });
	expect(await fingerprint()).toEqual(before);
});

test('a large recovery index spans multiple verified parts and rejects a missing final chunk', async ({ page }) => {
	await install(page);
	const result = await page.evaluate(async () => {
		const path = '/src/lib/db/index.ts';
		const backups = '/src/lib/profiles/backup.ts';
		const adapter = '/src/lib/profiles/test-backup-io.ts';
		const codec = '/src/lib/profiles/codec.ts';
		const { db } = await import(/* @vite-ignore */ path);
		const { makeBackup, listBackups } = await import(/* @vite-ignore */ backups);
		const { testIO } = await import(/* @vite-ignore */ adapter);
		const { decodeRecord } = await import(/* @vite-ignore */ codec);
		// Stand in for thousands of asset keys without opening thousands
		// of IndexedDB transactions in each browser.
		const name = '雪'.repeat(360_000);
		const copy = await makeBackup(db, { name, id: 'original' });
		const { index } = decodeRecord(await testIO.read(copy.id, 0, false));
		const before = await listBackups();
		const read = testIO.read.bind(testIO);
		testIO.read = async (id: string, part: number, pending: boolean) => {
			if (id === copy.id && part === index.first + index.count - 1) throw new Error('Lost part');
			return read(id, part, pending);
		};
		try {
			const after = await listBackups();
			return { parts: index.count, intact: before.backups[0].profile.name === name,
				unreadable: after.unreadable, visible: after.backups.length };
		} finally { testIO.read = read; }
	});
	expect(result).toEqual({ parts: 2, intact: true, unreadable: true, visible: 0 });
});

test('a legacy JSON picker imports only the selected card, matching state and linked conversation', async ({ page }) => {
	await install(page);
	const original = await readSave(page);
	await page.goto('/app/settings/data');
	await waitForHydration(page, false);
	const stamp = '2022-06-08T09:10:00Z';
	const legacy = {
		version: '1.0', exportedAt: stamp,
		data: {
			personas: [
				{ id: 'day', name: 'Day', systemPrompt: 'Day prompt' },
				{ id: 'night', name: 'Night', systemPrompt: 'Night prompt' }
			],
			characterStates: [{ personaId: 'night', affection: 41 }, { personaId: 'day', affection: 68 }],
			facts: [{ personaId: 'day', createdAt: stamp, content: 'Day fact', category: 'user' }],
			sessions: [{ id: 718, personaId: 'night', startedAt: stamp }],
			conversationTurns: [
				{ personaId: 'day', role: 'user', content: 'Day only', createdAt: stamp },
				{ sessionId: 718, role: 'assistant', content: 'Night only', createdAt: stamp }
			],
			completedEvents: [{ personaId: 'night', eventId: 'night-event', completedAt: stamp }]
		}
	};

	await openImport(page, { ...legacy, data: { ...legacy.data, sessions: [] } });
	await expect(page.getByText('Invalid save file format')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Import', exact: true })).toHaveCount(0);
	await openImport(page, legacy);
	await expect(page.locator('.preview-details')).toContainText('Day');
	await page.locator('input[value="replace"]').check();
	await page.locator('.target-name input').fill('Tsuki');
	const submit = page.getByRole('button', { name: 'Import', exact: true });
	await expect(submit).toBeEnabled();
	await page.getByLabel('Companion to restore').click();
	await page.getByRole('option', { name: /Night/ }).click();
	await expect(submit).toBeDisabled();
	await expect(page.locator('.preview-details')).toContainText('Night');
	await page.locator('input[value="new"]').check();
	await submit.click();
	await expect(page.getByRole('button', { name: 'Back up Night' })).toBeVisible({ timeout: 25000 });
	const result = await readSave(page);
	expect(result.character).toMatchObject([{ name: 'Night', systemPrompt: 'Night prompt', affection: 41 }]);
	expect(result.facts).toHaveLength(0);
	expect(result.sessions).toHaveLength(1);
	expect(result.turns).toMatchObject([{ sessionId: result.sessions[0].id, content: 'Night only' }]);
	expect(result.events).toMatchObject([{ eventId: 'night-event' }]);
	expect(result.settings).toEqual({});
	expect(result.mcp).toBeNull();
	await page.goto('/app/settings/persona');
	await page.getByRole('button', { name: 'Switch to Tsuki', exact: true }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(original);
});
