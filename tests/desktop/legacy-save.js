// Frozen v0.23.1 layout, deliberately independent of the application's schema.
// Only execute in an empty test origin. A previously used database is a test failure.
async function seedReleasedSave(encodedBlobs = false, name = 'Tsuki', schema = 6) {
	if (localStorage.length || (indexedDB.databases && (await indexedDB.databases()).length)) {
		throw new Error('Fixture must run in a fresh test origin');
	}
	const now = new Date();
	const original = {
		id: 13, name, systemPrompt: 'Original private prompt', extensions: {},
		mood: { primary: 'neutral', intensity: 50, causes: [] }, energy: 100,
		affection: 353, trust: 51, intimacy: 40, comfort: 78, respect: 66,
		appMode: 'dating_sim', relationshipStage: 'friend',
		personality: { openness: 20, warmth: 43, assertiveness: -10, playfulness: 30, sensitivity: 20,
			likesTeasing: 0, prefersDirectness: -10, romanticStyle: 'slow_burn' },
		lastInteraction: now, lastDecayAt: now, firstMet: new Date('2025-04-04T12:30:00Z'),
		daysKnown: 432, totalInteractions: 1234, currentStreak: 5, longestStreak: 54,
		streakLastDate: null, completedEvents: ['fixture-event'], createdAt: now, updatedAt: now
	};
	// Dexie multiplies its schema version by ten in IndexedDB.
	const request = indexedDB.open('utsuwa-db', schema * 10);
	await new Promise((resolve, reject) => {
		let initialized = false;
		request.onerror = () => reject(request.error);
		request.onupgradeneeded = event => {
			if (event.oldVersion) throw new Error('Refusing to seed a used database');
			initialized = true;
			const db = request.result;
			/** @param {string} name @param {string[]} fields @param {object} row */
			function table(name, fields, row) {
				const store = db.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
				if (schema === 1) {
					store.createIndex('personaId', 'personaId', { unique: name === 'characterStates' || name === 'companion' });
					Object.assign(row, { personaId: 'default' });
					const extra = { ...row, personaId: 'other' };
					if (name === 'characterStates') store.add({ ...extra, id: 77, name: 'Retained legacy state',
						systemPrompt: 'Other private prompt', totalInteractions: 47, completedEvents: ['other-moment'] });
					if (name === 'facts') store.add({ ...extra, id: 12, content: 'Other private fact' });
					if (name === 'sessions') store.add({ ...extra, id: 72, keyTopics: ['other'] });
					if (name === 'conversationTurns') {
						// The session is the only record naming this message's owner.
						const { personaId: _owner, ...linked } = extra;
						store.add({ ...linked, id: 22, sessionId: 72, content: 'Other private message' });
					}
					if (name === 'completedEvents') store.add({ ...extra, id: 92, eventId: 'other-moment' });
				}
				for (const field of fields) store.createIndex(field, field === '[executed+triggerAt]' ? ['executed', 'triggerAt'] : field);
				store.add(row);
			}
			if (schema === 1) {
				table('companion', [], { id: 55, content: 'Old companion record' });
				localStorage.setItem('utsuwa-persona-cards', JSON.stringify({
					default: { name, systemPrompt: original.systemPrompt },
					other: { name: 'Retained second card' }
				}));
				localStorage.setItem('utsuwa-persona-active-id', 'default');
			}
			table('characterStates', ['updatedAt'], original);
			table('facts', ['category', 'importance', 'createdAt'], {
				id: 11, category: 'user', content: '椿 remembers blue seashells', referenceCount: 1,
				importance: 82, confidence: 1, embedding: [0.125, -0.5], createdAt: now
			});
			table('sessions', ['startedAt'], { id: 71, startedAt: now, messageCount: 1, keyTopics: ['original'] });
			table('conversationTurns', ['sessionId', 'createdAt'], {
				id: 21, sessionId: 71, role: 'user', content: 'Original private message', createdAt: now
			});
			table('completedEvents', ['eventId', 'completedAt'], { id: 91, eventId: 'fixture-event', completedAt: now });
			if (schema >= 4) table('reminders', ['sessionId', 'triggerAt', 'executed',
				...(schema >= 5 ? ['[executed+triggerAt]'] : []), ...(schema >= 6 ? ['dismissed'] : [])], {
				id: 31, content: 'Original reminder', sessionId: 71, triggerAt: new Date('2099-01-01'), executed: 0, createdAt: now
			});
		};
		request.onsuccess = () => {
			request.result.close();
			if (initialized) resolve(true);
			else reject(new Error('Refusing to reuse an existing database'));
		};
	});
	/** @param {string} name @param {string} storeName @param {Record<string, unknown>} values */
	async function assets(name, storeName, values) {
		// WebKit's ephemeral data store rejects native blobs. Match the
		// released localForage fallback in private browsing contexts.
		if (encodedBlobs) {
			for (const [key, blob] of Object.entries(values)) {
				if (!(blob instanceof Blob)) continue;
				const reader = new FileReader();
				const data = await new Promise((resolve, reject) => {
					reader.onload = () => resolve(String(reader.result).split(',')[1]);
					reader.onerror = () => reject(reader.error);
					reader.readAsDataURL(blob);
				});
				values[key] = { __local_forage_encoded_blob: true, data, type: blob.type };
			}
		}
		await new Promise((resolve, reject) => {
			let created = false;
			const open = indexedDB.open(name, 2);
			open.onerror = () => reject(open.error);
			open.onupgradeneeded = event => {
				if (event.oldVersion) throw new Error('Refusing to seed a used asset store');
				created = true;
				if (open.transaction) open.transaction.onerror = () => reject(new Error('Cannot seed ' + name));
				const store = open.result.createObjectStore(storeName);
				open.result.createObjectStore('local-forage-detect-blob-support');
				for (const [key, value] of Object.entries(values)) store.add(value, key);
			};
			open.onsuccess = () => {
				open.result.close();
				if (created) resolve(true);
				else reject(new Error('Refusing to reuse an existing asset store'));
			};
		});
	}
	const model = await (await fetch('/models/Vita.vrm')).blob();
	if (model.size < 1000000) throw new Error('Missing model fixture');
	const photo = await (await fetch('/favicon-light.png')).blob();
	const thumbnail = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=';
	await assets('utsuwa-vrm', 'models', {
		'model-list': [{ id: 'custom-fixture', name: 'My own VRM', createdAt: 1, isDefault: false }],
		'model-blob-custom-fixture': model, 'active-model-id': 'custom-fixture',
		...Object.fromEntries(['custom-fixture','default-sample-b','default-vita','default-victoria'].map(id => ['model-preview-v2-' + id, thumbnail]))
	});
	await assets('utsuwa-keepsakes', 'images', {
		'keepsake-index': [{ id: 'photo', mimeType: 'image/png', createdAt: 42 }],
		'keepsake-blob-photo': photo
	});
	await assets('utsuwa-backgrounds', 'images', { 'bg-fixture': photo });
	await assets('utsuwa-animations', 'files', { 'anim-blob-fixture': new Blob(['preserve this file']) });
	localStorage.setItem('utsuwa-settings', JSON.stringify({
		addedProviders: { openai: true, anthropic: true },
		providerConfigs: { openai: { apiKey: 'fixture-only', baseUrl: 'https://example.invalid/v1', modelId: 'original-model', voiceId: 'private' },
			anthropic: { apiKey: 'never-share' } }, hotkeys: { focusChat: 'Ctrl+Shift+B' }
	}));
	localStorage.setItem('utsuwa-display', JSON.stringify({ textRevealSpeed: 'off' }));
	localStorage.setItem('utsuwa-module-consciousness', JSON.stringify({ enabled: false, settings: { model: 'my-model' } }));
	localStorage.setItem('utsuwa-mcp-v1', JSON.stringify([{ id: 'test', name: 'Private MCP', enabled: false, url: 'https://example.invalid/' }]));
	localStorage.setItem('utsuwa-overlay-locked', 'true');
	return model.size;
}
