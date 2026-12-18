import { expect, test } from '@playwright/test';
import { configureChat, create, install, readSave, ready, send } from './profile-helpers';
import { waitForHydration } from './helpers';

test('a remote turn and its session metadata can fail separately without dropping or duplicating a message', async ({ page }) => {
	await install(page, true);
	const overlay = await page.context().newPage();
	await overlay.goto('/overlay');
	await waitForHydration(overlay, false);
	await create(page, 'Quiet');
	await ready(page, 'Quiet');
	await expect(overlay.getByRole('button', { name: 'Switch companion, currently Quiet' })).toBeVisible();
	await overlay.evaluate(async () => {
		const storage = '/src/lib/db/index.ts';
		const memory = '/src/lib/engine/memory-session.ts';
		const { db } = await import(/* @vite-ignore */ storage);
		const { recordTurn } = await import(/* @vite-ignore */ memory);
		const insert = db.conversationTurns.add;
		const update = db.sessions.update;
		db.conversationTurns.add = db.sessions.update = async () => {
			throw new DOMException('Disk full', 'QuotaExceededError');
		};
		Object.assign(window, {
			allowInsert() { db.conversationTurns.add = insert; },
			allowCount() { db.sessions.update = update; }
		});
		await recordTurn({ role: 'user', content: 'Only for Quiet' });
		await recordTurn({ role: 'assistant', content: 'I remember' });
	});
	const switchBack = page.getByRole('button', { name: 'Switch to Tsuki' });
	await switchBack.click();
	await expect(page.getByRole('alert')).toContainText("Couldn't save your changes");
	expect((await readSave(page)).turns).toEqual([]);
	await overlay.evaluate('window.allowInsert()');
	await switchBack.click();
	await expect(page.getByRole('alert')).toContainText("Couldn't save your changes");
	expect((await readSave(page)).turns).toHaveLength(1);
	await overlay.evaluate('window.allowCount()');
	await switchBack.click();
	await ready(page, 'Tsuki');
	await expect(overlay.getByRole('button', { name: 'Switch companion, currently Tsuki' })).toBeVisible();
	expect((await readSave(page)).turns).toHaveLength(1);
	await page.getByRole('button', { name: 'Switch to Quiet' }).click();
	await ready(page, 'Quiet');
	const restored = await readSave(page);
	expect(restored.turns.map((t: { content: string }) => t.content)).toEqual(['Only for Quiet', 'I remember']);
	expect(restored.sessions).toHaveLength(1);
	expect(restored.sessions[0].messageCount).toBe(2);
});

test('draft photos, microphone permission and an unanswered tool request each block a switch', async ({ page }) => {
	await install(page);
	await create(page, 'Hoshi');
	await ready(page, 'Hoshi');
	const switchBack = page.getByRole('button', { name: 'Switch to Tsuki' });
	await page.evaluate(async () => {
		const path = '/src/lib/stores/chat-draft.svelte.ts';
		const { chatDraftStore } = await import(/* @vite-ignore */ path);
		chatDraftStore.addPending({ id: 'unfinished' }, URL.createObjectURL(new Blob(['photo'])));
	});
	await switchBack.click();
	await expect(page.getByRole('alert')).toContainText('Send or remove the photos');
	await page.evaluate(async () => {
		const draft = '/src/lib/stores/chat-draft.svelte.ts';
		const settings = '/src/lib/stores/settings.svelte.ts';
		const recorder = '/src/lib/services/stt/openai-stt.ts';
		const stt = '/src/lib/stores/stt.svelte.ts';
		const { chatDraftStore } = await import(/* @vite-ignore */ draft);
		if (chatDraftStore.pending.length !== 1) throw new Error('Lost attachment');
		chatDraftStore.removePending('unfinished');
		const { settingsStore } = await import(/* @vite-ignore */ settings);
		settingsStore.markProviderAdded('local-stt');
		const { openAiSttService } = await import(/* @vite-ignore */ recorder);
		const { sttStore } = await import(/* @vite-ignore */ stt);
		openAiSttService.startListening = () => new Promise(resolve => {
			Object.assign(window, { declineMicrophone: () => resolve(false) });
		});
		void sttStore.startListening(() => {});
	});
	await switchBack.click();
	await expect(page.getByRole('alert')).toContainText('Finish the current reply');
	await page.evaluate('window.declineMicrophone()');
	let count = 0;
	const complete = Promise.withResolvers<void>();
	await page.route('**/api/mcp/call', async route => {
		count++;
		await complete.promise;
		await route.fulfill({ json: { content: 'done', isError: false } });
	});
	const toolRequest = page.waitForRequest('**/api/mcp/call');
	await page.evaluate(async () => {
		const path = '/src/lib/services/mcp/capability.ts';
		const { callTool } = await import(/* @vite-ignore */ path);
		Object.assign(window, { tool: callTool({ id: 'offline', enabled: true }, 'search', { q: 'daylight' }) });
	});
	await toolRequest;
	try {
		await switchBack.click();
		await expect(page.getByRole('alert')).toContainText('Finish the current reply');
		await ready(page, 'Hoshi');
	} finally { complete.resolve(); }
	await page.evaluate('window.tool');
	await switchBack.click();
	await ready(page, 'Tsuki');
	expect(count).toBe(1);
});

test('outbound prompts, credentials, history and delayed broadcasts stay with their active companion', async ({ page }) => {
	test.setTimeout(90000);
	await install(page);
	const requests: string[] = [];
	await page.route('**/api/chat', async route => {
		requests.push(route.request().postData()!);
		const reply = 'Understood.\n```json\n{"mood_change":{"emotion":"happy","intensity_delta":0}}\n```';
		await route.fulfill({ contentType: 'text/plain', body: '0:' + JSON.stringify(reply) + '\n' });
	});
	await configureChat(page, 'alpine-credential', 'gpt-4o-mini');
	await create(page, 'Juniper');
	await ready(page, 'Juniper');
	await configureChat(page, 'forest-credential', 'gpt-4o');
	await page.evaluate(async () => {
		const path = '/src/lib/stores/display.svelte.ts';
		(await import(/* @vite-ignore */ path)).displayStore.setChatDisplayMode('sidebar');
	});
	await page.goto('/app');
	await waitForHydration(page, false);
	await send(page, 'Juniper owns the violet compass.');
	const conversation = page.locator('.chat-window .messages');
	await expect(conversation.locator('.message')).toHaveCount(2);
	const first = requests.join(' ');
	expect(first).toContain('forest-credential');
	expect(first).toContain('violet compass');
	for (const other of ['alpine-credential', 'Original private', 'blue seashells', 'Original reminder', 'Private MCP']) {
		expect(first).not.toContain(other);
	}
	const channels = await page.evaluate(async () => {
		const path = '/src/lib/db/storage-inventory.ts';
		return (await import(/* @vite-ignore */ path)).STORAGE_INVENTORY.broadcast;
	});
	const picker = (name: string) => page.getByRole('button', { name: 'Switch companion, currently ' + name });
	await picker('Juniper').click();
	await page.getByRole('button', { name: 'Tsuki', exact: true }).click();
	await expect(picker('Tsuki')).toBeVisible({ timeout: 15000 });
	await expect(page.locator('body')).not.toContainText('violet compass');
	expect(await page.evaluate(() => Object.values(sessionStorage).join(''))).not.toContain('violet compass');
	requests.length = 0;
	await send(page, 'Tsuki, what did we talk about?');
	const second = requests.join(' ');
	expect(second).toContain('alpine-credential');
	expect(second).toContain('Original private prompt');
	expect(second).toContain('Original private message');
	for (const other of ['forest-credential', 'violet compass', 'Juniper']) expect(second).not.toContain(other);
	// The fixture has enough interactions to trigger a relationship event.
	const moment = page.getByRole('dialog');
	if (await moment.isVisible()) await moment.getByRole('button', { name: 'Close', exact: true }).click();
	await picker('Tsuki').click();
	await page.getByRole('button', { name: 'Juniper', exact: true }).click();
	await expect(picker('Juniper')).toBeVisible({ timeout: 15000 });
	await expect(conversation.locator('.message')).toHaveCount(2);
	await expect(conversation).toContainText('violet compass');
	await expect(conversation).not.toContainText('Tsuki');
	await expect(conversation).toContainText('Understood.');
	const current = await page.evaluate(async old => {
		const path = '/src/lib/db/storage-inventory.ts';
		const memoryPath = '/src/lib/engine/memory-session.ts';
		const { getWorkingMemory, onRemoteTurn } = await import(/* @vite-ignore */ memoryPath);
		const current = (await import(/* @vite-ignore */ path)).STORAGE_INVENTORY.broadcast;
		const oldBus = new BroadcastChannel(old.memory);
		const currentBus = new BroadcastChannel(current.memory);
		const received = new Promise<void>(resolve => {
			const stop = onRemoteTurn((turn: { content: string }) => {
				if (turn.content === 'Current reply') { stop(); resolve(); }
			});
		});
		oldBus.postMessage({ role: 'assistant', content: 'Stale reply', createdAt: new Date().toISOString() });
		currentBus.postMessage({ role: 'assistant', content: 'Current reply', createdAt: new Date().toISOString() });
		await received;
		oldBus.close();
		currentBus.close();
		return { current, text: JSON.stringify(getWorkingMemory().turns) };
	}, channels);
	expect(current.current.memory).not.toBe(channels.memory);
	expect(current.text).toContain('Current reply');
	expect(current.text).toContain('violet compass');
	expect(current.text).not.toContain('Stale reply');
	expect(current.text).not.toContain('Original private message');
	requests.length = 0;
	await send(page, 'Are we all set?');
	expect((requests.join(' ').match(/violet compass/g) ?? []).length).toBe(1);
	await expect(conversation.locator('.message')).toHaveCount(5);
	page.once('dialog', dialog => dialog.accept());
	await page.getByRole('button', { name: 'Clear chat history' }).click();
	await expect(conversation.locator('.message')).toHaveCount(0);
	await picker('Juniper').click();
	await page.getByRole('button', { name: 'Tsuki', exact: true }).click();
	await expect(picker('Tsuki')).toBeVisible({ timeout: 15000 });
	await picker('Tsuki').click();
	await page.getByRole('button', { name: 'Juniper', exact: true }).click();
	await expect(picker('Juniper')).toBeVisible({ timeout: 15000 });
	await expect(conversation.getByText('No messages yet.')).toBeAttached();
	expect((await readSave(page)).turns).toHaveLength(4);
});

test('a reminder waiting behind a reply retains the old window until it dispatches once', async ({ page }) => {
	await install(page);
	await create(page, 'Pending');
	await ready(page, 'Pending');
	const button = page.getByRole('button', { name: 'Switch to Tsuki' });
	await page.evaluate(async () => {
		const store = '/src/lib/stores/chat.svelte.ts';
		const reminders = '/src/lib/services/chat/reminder-chat.ts';
		const { chatStore } = await import(/* @vite-ignore */ store);
		const { sendReminderMessage } = await import(/* @vite-ignore */ reminders);
		const output: string[] = [];
		chatStore.setLoading(true);
		sendReminderMessage((text: string) => output.push(text), 'deliver once');
		Object.assign(window, { output, freeChat: () => chatStore.setLoading(false) });
	});
	// Use the manager directly to exercise the interval after the button
	// becomes available but before the queued reminder runs.
	const blocked = await page.evaluate(async () => {
		const path = '/src/lib/profiles/manager.svelte.ts';
		const { profileManager } = await import(/* @vite-ignore */ path);
		(window as Window & { freeChat?: () => void }).freeChat?.();
		return profileManager.change({ type: 'activate', id: 'original' }).then(() => false, () => true);
	});
	expect(blocked).toBe(true);
	await expect.poll(() => page.evaluate('window.output')).toEqual(['deliver once']);
	await button.click();
	await ready(page, 'Tsuki');
	expect((await readSave(page)).reminders[0].content).toBe('Original reminder');
});

test('concurrent switch requests do not double-commit or leave a window paused', async ({ page }) => {
	test.setTimeout(90000);
	await install(page, true);
	const overlay = await page.context().newPage();
	await overlay.goto('/overlay');
	await waitForHydration(overlay, false);
	await create(page, 'Paired');
	await ready(page, 'Paired');
	await expect(overlay.getByRole('button', { name: 'Switch companion, currently Paired' })).toBeVisible({ timeout: 15000 });
	const revision = Number(await page.evaluate(() => localStorage.getItem('utsuwa.profiles.revision')));
	for (const p of [page, overlay]) {
		await p.evaluate(async () => {
			const path = '/src/lib/profiles/manager.svelte.ts';
			const { profileManager } = await import(/* @vite-ignore */ path);
			const sync = new BroadcastChannel('test-start-both');
			sync.onmessage = () => {
				sync.close();
				void profileManager.change({ type: 'activate', id: 'original' }).catch(() => {
					document.documentElement.dataset.refused = 'true';
				});
			};
		});
	}
	await page.evaluate(() => {
		const sync = new BroadcastChannel('test-start-both');
		sync.postMessage('go');
		sync.close();
	});
	for (const p of [page, overlay]) {
		await p.waitForFunction(prev => !document.body.inert && (document.documentElement.dataset.refused === 'true' ||
			Number(localStorage.getItem('utsuwa.profiles.revision')) !== prev), revision);
	}
	const advanced = Number(await page.evaluate(() => localStorage.getItem('utsuwa.profiles.revision')));
	expect([revision, revision + 1]).toContain(advanced);
	if (advanced === revision) await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	await expect(overlay.getByRole('button', { name: 'Switch companion, currently Tsuki' })).toBeVisible({ timeout: 15000 });
	expect(Number(await page.evaluate(() => localStorage.getItem('utsuwa.profiles.revision')))).toBe(revision + 1);
	expect((await readSave(overlay)).storage).toEqual((await readSave(page)).storage);
});

test('a cancelled switch cannot leave a late reminder poll holding the other window', async ({ page }) => {
	await install(page);
	const result = await page.evaluate(async () => {
		const stores = '/src/lib/stores/reminders.svelte.ts';
		const { reminderStore } = await import(/* @vite-ignore */ stores);
		const original = Object.getOwnPropertyDescriptor(reminderStore, 'currentPoll')!;
		let started!: () => void, settle!: () => void;
		const poll = new Promise<void>(resolve => { settle = resolve; });
		const waiting = new Promise<void>(resolve => { started = resolve; });
		Object.defineProperty(reminderStore, 'currentPoll', { get() { started(); return poll; } });
		const channel = new BroadcastChannel('utsuwa.profiles.switch');
		const messages: string[] = [];
		const cancelled = new Promise<void>(resolve => {
			channel.onmessage = event => {
				messages.push(event.data.ticket);
				if (event.data.ticket === 'barrier') resolve();
			};
		});
		const resumed = new Promise<void>(resolve => {
			const observer = new MutationObserver(() => {
				if (!document.body.inert) { observer.disconnect(); resolve(); }
			});
			observer.observe(document.body, { attributes: true, attributeFilter: ['inert'] });
		});
		channel.postMessage({ action: 'prepare', ticket: 'cancelled', activation: '' });
		await waiting;
		channel.postMessage({ action: 'release', ticket: 'cancelled' });
		// Messages from one sender arrive in order. Receiving the denial for
		// this stale activation proves the release reached the coordinator.
		channel.postMessage({ action: 'prepare', ticket: 'barrier', activation: 'stale' });
		await cancelled;
		Object.defineProperty(reminderStore, 'currentPoll', original);
		settle();
		await resumed;
		channel.close();
		return { messages, inert: document.body.inert };
	});
	expect(result).toEqual({ messages: ['barrier'], inert: false });
	await create(page, 'Retry');
	await ready(page, 'Retry');
});

test('a failed provider edit blocks switching until it can be saved and stays out of the other companion', async ({ page }) => {
	await install(page);
	await create(page, 'Edit retry', true);
	await ready(page, 'Edit retry');
	const prior = await readSave(page);
	await page.evaluate(async () => {
		const settings = '/src/lib/stores/settings.svelte.ts';
		const inventory = '/src/lib/db/storage-inventory.ts';
		const { settingsStore } = await import(/* @vite-ignore */ settings);
		const { STORAGE_INVENTORY: names } = await import(/* @vite-ignore */ inventory);
		const write = Storage.prototype.setItem;
		Storage.prototype.setItem = function (key, value) {
			if (key === names.localStorage.settings) throw new DOMException('No space', 'QuotaExceededError');
			write.call(this, key, value);
		};
		Object.assign(window, { allowSettings: () => { Storage.prototype.setItem = write; } });
		settingsStore.setProviderConfig('openai', { apiKey: 'secondary-edit-only' });
	});
	await expect(page.getByText(/Some settings haven't saved/)).toBeVisible();
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await expect(page.getByText(/Couldn't save your changes/)).toBeVisible();
	await expect(page.locator('body')).not.toContainText('secondary-edit-only');
	expect((await readSave(page)).settings).toEqual(prior.settings);
	await page.evaluate('window.allowSettings()');
	await page.getByRole('button', { name: 'Try again', exact: true }).click();
	await expect(page.getByText(/Some settings haven't saved/)).toHaveCount(0);
	expect((await readSave(page)).settings.providerConfigs.openai.apiKey).toBe('secondary-edit-only');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect((await readSave(page)).settings.providerConfigs.openai.apiKey).toBe('fixture-only');
	await page.getByRole('button', { name: 'Switch to Edit retry' }).click();
	await ready(page, 'Edit retry');
	expect((await readSave(page)).settings.providerConfigs.openai.apiKey).toBe('secondary-edit-only');
});

test('a new companion can choose a different saved provider and finish chat setup through Settings', async ({ page }) => {
	await install(page);
	const initial = await readSave(page);
	const requests: string[] = [];
	await page.route('**/api/providers/models', route => route.fulfill({
		json: { models: [{ id: 'claude-test', name: 'Second companion model' }] }
	}));
	await page.route('**/api/chat', async route => {
		requests.push(route.request().postData()!);
		await route.fulfill({ contentType: 'text/plain', body: '0:"Hello there."\n' });
	});
	await page.getByRole('button', { name: 'Add companion' }).click();
	const dialog = page.getByRole('dialog', { name: 'New companion' });
	await dialog.getByLabel('Profile name').fill('Robin');
	await dialog.getByRole('radio', { name: 'Use a saved provider' }).check();
	await dialog.getByLabel('Saved connection').click();
	await page.getByRole('option', { name: 'Anthropic', exact: true }).click();
	await expect(dialog).not.toContainText('fixture-only');
	await expect(dialog).not.toContainText('never-share');
	await dialog.getByRole('button', { name: 'Create and switch' }).click();
	await ready(page, 'Robin');
	const robin = await readSave(page);
	expect(robin.model).toBeNull();
	expect(robin.settings).toEqual({
		addedProviders: { anthropic: true }, providerConfigs: { anthropic: { apiKey: 'never-share' } }
	});
	await page.getByRole('link', { name: 'Set up chat' }).click();
	await page.getByRole('switch', { name: 'Chat (LLM)', exact: true }).click();
	await page.getByText('Select LLM provider...').click();
	await page.getByRole('menuitem', { name: /Anthropic/ }).click();
	await expect(page.locator('#llm-api-key')).toHaveValue('never-share');
	await page.getByRole('button', { name: 'Refresh models' }).click();
	await expect(page.locator('.model-dropdown-trigger')).toContainText('Second companion model');
	await page.goto('/app/settings/persona');
	await ready(page, 'Robin');
	await expect(page.getByRole('link', { name: 'Set up chat' })).toHaveCount(0);
	await page.goto('/app');
	await waitForHydration(page, false);
	await send(page, 'Hello, Robin.');
	expect(requests[0]).toContain('never-share');
	expect(requests[0]).toContain('claude-test');
	for (const secret of ['fixture-only', 'example.invalid', 'Original private', 'private memory', 'Private MCP']) {
		expect(requests[0]).not.toContain(secret);
	}
	await page.goto('/app/settings/persona');
	await ready(page, 'Robin');
	await page.getByRole('button', { name: 'Switch to Tsuki' }).click();
	await ready(page, 'Tsuki');
	expect(await readSave(page)).toEqual(initial);
});
