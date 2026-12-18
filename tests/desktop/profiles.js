// This test script runs only in the native test executable, before page code.
// @ts-nocheck
if (window.top === window && location.protocol !== 'about:') {
	const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);
	const log = message => invoke('probe_progress', { message: surface + ' ' + message });
	const fail = error => invoke('probe_done', { error: surface + ' ' + location.pathname + ' ' + String(error) });
	if (rollback) {
		window.addEventListener('securitypolicyviolation', e => log('Blocked by ' + e.violatedDirective));
		window.addEventListener('error', e => log('Script error ' + (e.error?.name || 'loading asset')));
		window.addEventListener('unhandledrejection', e => log('Unhandled ' + e.reason?.name));
	}
	const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
	const find = label => Array.from(document.querySelectorAll('button')).find(b =>
		b.textContent.trim() === label || b.getAttribute('aria-label') === label);
	async function until(read, description) {
		const deadline = Date.now() + 40_000;
		while (Date.now() < deadline) {
			const ready = await read();
			if (ready) return ready;
			const problem = document.querySelector('[role=alert]');
			if (problem) throw new Error(problem.textContent);
			await delay(100);
		}
		throw new Error('Timed out waiting for ' + description);
	}
	const button = name => until(() => find(name), name);
	const active = name => until(() => find('Switch companion, currently ' + name), 'overlay ' + name);
	const waitOverlay = name => until(() => localStorage.getItem('probe-overlay') === name, 'peer on ' + name);
	// Keep synthetic prompts, dummy keys and model downloads offline.
	const fetchLocal = window.fetch.bind(window);
	window.fetch = (request, init) => {
		const url = new URL(request.url || request, location.href);
		if (url.protocol === 'ipc:' || url.hostname === 'ipc.localhost' || url.hostname === location.hostname ||
			['blob:', 'data:'].includes(url.protocol)) return fetchLocal(request, init);
		return Promise.reject(new Error('Offline test'));
	};
	// On a slow drive the backup list can be ready before the live character
	// read. Hold that read behind a separate transaction in the main WebView.
	let startupRead = 'unseen';
	if (!rollback && !legacy && surface === 'main' && localStorage.getItem('probe-stage') === 'backup') {
		const read = IDBObjectStore.prototype.getAll;
		IDBObjectStore.prototype.getAll = function (...args) {
			const request = read.apply(this, args);
			if (this.name !== 'characterStates' || this.transaction.db.name !== 'utsuwa-db') return request;
			const count = args[1] ?? args[0]?.count;
			if (count === 2 && startupRead === 'unseen') {
				startupRead = 'inspected';
				const lock = this.transaction.db.transaction('characterStates', 'readwrite').objectStore('characterStates');
				const end = performance.now() + 600;
				const hold = () => {
					if (performance.now() < end) lock.count().onsuccess = hold;
				};
				hold();
			} else if (count === 1 && startupRead === 'inspected') {
				IDBObjectStore.prototype.getAll = read;
				request.addEventListener('success', () => {
					if (request.result[0]?.id === 13) startupRead = 'loaded';
				});
			}
			return request;
		};
	}
	window.addEventListener('DOMContentLoaded', () => run().catch(fail), { once: true });

	async function getRecords(database, storeName) {
		return new Promise((resolve, reject) => {
			const open = indexedDB.open(database);
			open.onupgradeneeded = () => open.transaction.abort();
			open.onerror = () => reject(new Error('Missing test database ' + database));
			open.onsuccess = () => {
				const db = open.result;
				const read = db.transaction(storeName).objectStore(storeName).getAll();
				read.onsuccess = () => { db.close(); resolve(read.result); };
				read.onerror = () => reject(read.error);
			};
		});
	}
	async function digest(file) {
		const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
		return Array.from(new Uint8Array(bytes)).join(',');
	}

	async function addLook() {
		await until(() => document.querySelector('.model-card.active')?.textContent.includes('My own VRM'), 'custom base avatar');
		(await button('Add look')).click();
		const field = await until(() => document.querySelector('.wardrobe-editor input[type=file]'), 'wardrobe input');
		const asset = await (await fetch('/models/AvatarSample_B.vrm')).blob();
		localStorage.setItem('probe-look', await digest(asset));
		const data = new DataTransfer();
		data.items.add(new File([asset], 'Winter.vrm'));
		field.files = data.files;
		field.dispatchEvent(new Event('change', { bubbles: true }));
		await until(() => find('Save look') && !find('Save look').disabled, 'an enabled save button');
		find('Save look').click();
		await button('Wear Winter');
		await log('saved wardrobe file');
	}

	async function verify(prefix) {
		const db = prefix + 'utsuwa-db';
		const [character] = await getRecords(db, 'characterStates');
		const [fact] = await getRecords(db, 'facts');
		const [turn] = await getRecords(db, 'conversationTurns');
		const [reminder] = await getRecords(db, 'reminders');
		const files = await getRecords(prefix + 'utsuwa-vrm', 'models');
		const original = files.find(file => file instanceof Blob && file.size === Number(localStorage.getItem('probe-bytes')));
		if (!original) throw new Error('Missing avatar');
		const originalHash = await digest(original);
		if (!localStorage.getItem('probe-original')) localStorage.setItem('probe-original', originalHash);
		if (localStorage.getItem('probe-original') !== originalHash) throw new Error('Avatar bytes changed');
		if (localStorage.getItem('probe-look')) {
			const entry = files.find(file => file?.version === 1 && file.looks)?.looks[0];
			if (entry?.baseId !== 'custom-fixture' || entry.enabled) throw new Error('Wrong wardrobe owner or permissions');
			let look = files.find(file => file instanceof Blob && file !== original);
			if (!look) {
				const root = await navigator.storage.getDirectory();
				const dir = await root.getDirectoryHandle(prefix + 'utsuwa-looks-v1');
				look = await (await dir.getFileHandle(entry.id + '.vrm')).getFile();
			}
			if (await digest(look) !== localStorage.getItem('probe-look')) throw new Error('Wardrobe bytes changed');
		}
		if (character.name !== 'Tsuki' || character.totalInteractions !== 1234 ||
			character.id !== 13 || !(character.firstMet instanceof Date) ||
			fact.content !== '椿 remembers blue seashells' || turn.sessionId !== 71 || reminder.sessionId !== 71 ||
			!localStorage.getItem(prefix + 'utsuwa-settings')?.includes('fixture-only')) throw new Error('Recovery mismatch');
	}
	// Deliberately reuse A's integer IDs. A reset or lookup that assumes
	// those IDs are global will delete or return the wrong records.
	async function fillSecondCompanion(prefix) {
		if (!/^utsuwa\.profile\.[a-f\d-]{36}\.$/.test(prefix)) throw new Error('Unexpected test prefix');
		await new Promise((resolve, reject) => {
			const open = indexedDB.open(prefix + 'utsuwa-db');
			open.onupgradeneeded = () => open.transaction.abort();
			open.onerror = () => reject(new Error('Missing secondary test database'));
			open.onsuccess = () => {
				const db = open.result;
				const tx = db.transaction(['facts', 'conversationTurns', 'sessions', 'reminders'], 'readwrite');
				const date = new Date('2025-01-02T00:00:00Z');
				tx.oncomplete = () => { db.close(); resolve(); };
				tx.onabort = () => { db.close(); reject(new Error('Could not write the second fixture')); };
				tx.objectStore('facts').add({ id: 11, category: 'user', content: 'Lake', importance: 42, createdAt: date });
				tx.objectStore('sessions').add({ id: 71, summary: 'Second', messageCount: 1, keyTopics: [], startedAt: date });
				tx.objectStore('conversationTurns').add({ id: 21, sessionId: 71, role: 'user', content: 'Lake', createdAt: date });
				tx.objectStore('reminders').add({
					id: 31, content: 'Second timer', sessionId: 71, triggerAt: new Date('2099-05-04'), executed: 0, createdAt: date
				});
			};
		});
		localStorage.setItem(prefix + 'utsuwa-settings', JSON.stringify({
			addedProviders: { openai: true }, providerConfigs: { openai: { apiKey: 'second-fixture-only' } }
		}));
		localStorage.setItem(prefix + 'utsuwa-mcp-v1', JSON.stringify([
			{ id: 'other', name: 'Second tool', enabled: false, askBeforeRun: false, url: 'https://example.invalid/' }
		]));
	}
	async function verifySecond(prefix, restored = false) {
		const db = prefix + 'utsuwa-db';
		const [fact] = await getRecords(db, 'facts');
		const [turn] = await getRecords(db, 'conversationTurns');
		const [session] = await getRecords(db, 'sessions');
		const [reminder] = await getRecords(db, 'reminders');
		const [tool] = JSON.parse(localStorage.getItem(prefix + 'utsuwa-mcp-v1') || '[]');
		const held = localStorage.getItem(prefix + 'utsuwa-paused-reminders');
		if (fact?.id !== 11 || fact.content !== 'Lake' || turn?.id !== 21 || turn.content !== 'Lake' ||
			turn.sessionId !== session?.id || session?.id !== 71 || reminder?.id !== 31 ||
			reminder.content !== 'Second timer' || reminder.sessionId !== session.id ||
			tool?.id !== 'other' || tool.enabled || tool.askBeforeRun !== restored ||
			held !== (restored ? '[31]' : null) ||
			!localStorage.getItem(prefix + 'utsuwa-settings')?.includes('second-fixture-only')) {
			throw new Error('The secondary fixture changed or restored with unsafe permissions');
		}
	}
	async function create(reuse) {
		(await button('Add companion')).click();
		const field = await until(() => document.querySelector('.new-companion input.settings-field'), 'creation form');
		const initial = await until(() => document.activeElement?.closest('.new-companion') && document.activeElement, 'creation form focus');
		if (initial !== field) throw new Error('Profile name did not receive initial focus');
		await log('verified profile name focus');
		field.value = 'Nori';
		field.dispatchEvent(new Event('input', { bubbles: true }));
		if (reuse) {
			const options = document.querySelectorAll('.new-companion input[type=radio]');
			if (options.length !== 2) throw new Error('Missing provider choice');
			options[1].click();
		}
		await until(() => !find('Create and switch')?.disabled && find('Create and switch'), 'enabled create');
		localStorage.setItem('probe-stage', 'added');
		find('Create and switch').click();
		await log('requested create');
	}

	async function switchLanguage(locale) {
		const picker = await button(locale === 'ja' ? 'Language' : '言語');
		const pointer = (node, type) => node.dispatchEvent(new PointerEvent(type, {
			pointerType: 'mouse', button: 0, bubbles: true, cancelable: true
		}));
		picker.focus();
		pointer(picker, 'pointerdown');
		pointer(picker, 'pointerup');
		const item = await until(() => document.querySelector('[role="option"][data-value="' + locale + '"]'), locale);
		localStorage.setItem('probe-language', locale);
		pointer(item, 'pointerdown');
		pointer(item, 'pointerup');
		await until(() => false, 'language reload ' + locale);
	}

	// This scenario starts from the released UI with no fixture, precreated
	// schema or saved character. Compare its own complete row across the upgrade.
	async function firstSave() {
		const persona = '/app/settings/persona';
		const name = '夕凪 🌙';
		const phase = localStorage.getItem('probe-stage');
		const rows = () => getRecords('utsuwa-db', 'characterStates');
		const open = (stage, path) => {
			localStorage.setItem('probe-stage', stage);
			location.replace(path);
		};
		if (location.pathname.endsWith('robots.txt')) {
			if (localStorage.length || (indexedDB.databases && (await indexedDB.databases()).length)) {
				throw new Error('First-run test requires empty storage');
			}
			localStorage.setItem('PARAGLIDE_LOCALE', 'ja');
			open('released', persona + '?v0.23.1');
			return;
		}
		await log('v0.23.1 first save ' + phase);
		if (phase === 'released') {
			const input = await until(() => {
				const field = document.querySelector('#character-name');
				return field?.value === 'Utsuwa' && document.documentElement.lang === 'ja' && field;
			}, 'the released Japanese first run');
			if (find('コンパニオンを追加')) throw new Error('First run used the new frontend');
			input.value = name;
			input.dispatchEvent(new Event('input', { bubbles: true }));
			input.dispatchEvent(new Event('blur'));
			await until(async () => (await rows())[0]?.name === name, 'released save');
			localStorage.setItem('probe-first-save', JSON.stringify(await rows()));
			open('upgraded', persona);
			return;
		}
		const compare = async () => {
			if (JSON.stringify(await rows()) !== localStorage.getItem('probe-first-save')) {
				throw new Error('The first-run original changed');
			}
		};
		if (phase === 'upgraded') {
			await button('コンパニオンを追加');
			await button('ルックを追加');
			if (document.documentElement.lang !== 'ja' || document.querySelector('#character-name')?.value !== name) {
				throw new Error('The upgrade lost the selected language or character');
			}
			await compare();
			open('language', '/app/settings/data');
			return;
		}
		if (phase === 'language') {
			await button(name + 'をバックアップ');
			await compare();
			localStorage.setItem('probe-stage', 'backup');
			await switchLanguage('ru');
			return;
		}
		if (phase === 'backup') {
			if (location.pathname !== '/app/settings/data') throw new Error('Language change left the Data page');
			(await button('Создать копию ' + name)).click();
			await button('Восстановить как нового компаньона');
			await compare();
			// Interrupt startup with a bad setting. Only the isolated original
			// is unreadable. The real backup must still open in a different store.
			localStorage.setItem('utsuwa-settings', '{"broken');
			open('recovery', persona);
			return;
		}
		if (phase === 'recovery') {
			const restore = await button('Восстановить как нового компаньона');
			if (document.documentElement.lang !== 'ru' || !find('Попробовать снова') || find('Добавить компаньона')) {
				throw new Error('Recovery did not open in Russian');
			}
			await compare();
			localStorage.setItem('probe-stage', 'restored');
			restore.click();
			return;
		}
		if (phase !== 'restored') throw new Error('Unexpected first-run stage');
		await button('Добавить компаньона');
		await button('Добавить образ');
		await until(() => document.querySelector('.companion:has(.active) bdi')?.textContent === 'Копия ' + name, 'restored label');
		const [catalog] = await getRecords('utsuwa.profiles.v1', 'records');
		const copy = await getRecords('utsuwa.profile.' + catalog.active + '.utsuwa-db', 'characterStates');
		if (catalog.active === 'original' || JSON.stringify(copy) !== localStorage.getItem('probe-first-save') ||
			localStorage.getItem('utsuwa-settings') !== '{"broken') throw new Error('First save did not restore separately');
		await compare();
		await log('verified v0.23.1 first save, Japanese upgrade and Russian recovery');
		await invoke('probe_done', { error: '' });
	}

	async function previousRelease() {
		const persona = '/app/settings/persona';
		const data = '/app/settings/data';
		const previous = '?v0.23.1';
		const phase = localStorage.getItem('probe-stage');
		const advance = (stage, href) => {
			localStorage.setItem('probe-stage', stage);
			location.replace(href);
		};
		const rows = async prefix => JSON.stringify(await Promise.all(
			['characterStates', 'facts', 'sessions', 'conversationTurns', 'completedEvents', 'reminders']
				.map(name => getRecords(prefix + 'utsuwa-db', name))
		));
		const compare = async (key, prefix) => {
			if (await rows(prefix) !== localStorage.getItem(key)) throw new Error('Unexpected record change in ' + key);
		};
		await log('v0.23.1 comparison ' + (phase || 'setup'));
		if (phase === 'interrupted') {
			if (!location.pathname.endsWith('robots.txt')) { location.replace('/robots.txt'); return; }
			// The test webview has now left the document doing the restore.
			const partial = localStorage.getItem('probe-partial');
			const rows = await getRecords('utsuwa.profile.' + partial + '.utsuwa-db', 'characterStates');
			if (rows[0]?.name !== 'Tsuki' || localStorage.getItem('utsuwa.profiles.state.' + partial) !== 'stage') {
				throw new Error('The interruption did not stop a partially written copy');
			}
			await new Promise((resolve, reject) => {
				const remove = indexedDB.deleteDatabase('utsuwa.profiles.v1');
				remove.onsuccess = resolve;
				remove.onerror = () => reject(remove.error);
			});
			advance('directory-lost', persona);
			return;
		}
		if (location.pathname.endsWith('robots.txt')) {
			const bytes = await seedReleasedSave(false, 'Before edit');
			localStorage.setItem('probe-bytes', String(bytes));
			advance('released', persona + previous);
			return;
		}
		if (phase === 'released' || phase === 'downgrade') {
			const expected = phase === 'released' ? 'Before edit' : 'Tsuki';
			const field = await until(() => {
				const input = document.querySelector('#character-name');
				return input?.value === expected && input;
			}, 'the released character');
			if (find('Add companion')) throw new Error('Rollback loaded the new code');
			if (phase === 'released') {
				field.value = 'Tsuki';
				field.dispatchEvent(new Event('input', { bubbles: true }));
				field.dispatchEvent(new Event('blur'));
				await until(async () => (await getRecords('utsuwa-db', 'characterStates'))[0]?.name === 'Tsuki', 'released write');
				localStorage.setItem('probe-A', await rows(''));
			}
			await verify('');
			await compare('probe-A', '');
			if (phase === 'released') advance('upgrade', persona);
			else advance('reset', data + previous);
			return;
		}
		if (phase === 'upgrade') {
			await button('Add companion');
			await verify('');
			await compare('probe-A', '');
			await create(true);
		} else if (phase === 'added') {
			await button('Switch to Tsuki');
			const [catalog] = await getRecords('utsuwa.profiles.v1', 'records');
			const prefix = 'utsuwa.profile.' + catalog.active + '.';
			const connection = localStorage.getItem(prefix + 'utsuwa-settings');
			if (!connection?.includes('fixture-only') || connection.includes('never-share')) throw new Error('Bad provider copy');
			localStorage.setItem('probe-prefix', prefix);
			localStorage.setItem('probe-connection', connection);
			localStorage.setItem('probe-B', await rows(prefix));
			await compare('probe-A', '');
			advance('downgrade', persona + previous);
			return;
		} else if (phase === 'reset') {
			(await button('Clear All Data')).click();
			const confirm = await button('Yes, Delete Everything');
			localStorage.setItem('probe-stage', 'wiped');
			confirm.click();
		} else if (phase === 'wiped') {
			await button('Clear All Data');
			if (localStorage.getItem('utsuwa-settings') || (await getRecords('utsuwa-db', 'facts')).length) {
				throw new Error('The released reset did not clear A');
			}
			advance('reopen', data);
			return;
		} else if (phase === 'reopen') {
			await button('Back up Nori');
			const prefix = localStorage.getItem('probe-prefix');
			if (localStorage.getItem('probe-connection') !== localStorage.getItem(prefix + 'utsuwa-settings')) {
				throw new Error('The released reset reached the other provider');
			}
			await compare('probe-B', prefix);
			const restore = await button('Restore as new companion');
			localStorage.setItem('probe-stage', 'recovered');
			restore.click();
		} else if (phase === 'recovered') {
			await button('Back up Tsuki copy');
			const [catalog] = await getRecords('utsuwa.profiles.v1', 'records');
			const copy = 'utsuwa.profile.' + catalog.active + '.';
			await verify(copy);
			await compare('probe-A', copy);
			await compare('probe-B', localStorage.getItem('probe-prefix'));
			localStorage.setItem('probe-copy', copy);

			// Start a second restore. Leave the page as soon as its first
			// character commits and stop the next backup part from decoding.
			const add = IDBObjectStore.prototype.add;
			IDBObjectStore.prototype.add = function (...args) {
				const name = this.transaction.db.name;
				const result = add.apply(this, args);
				if (this.name === 'characterStates' && name.startsWith('utsuwa.profile.')) {
					const id = name.slice('utsuwa.profile.'.length, -'.utsuwa-db'.length);
					this.transaction.addEventListener('complete', () => {
						if (localStorage.getItem('utsuwa.profiles.state.' + id) !== 'stage') return;
						Blob.prototype.arrayBuffer = () => new Promise(() => {});
						localStorage.setItem('probe-partial', id);
						advance('interrupted', '/robots.txt');
					}, { once: true });
				}
				return result;
			};
			(await button('Restore as new companion')).click();
		} else if (phase === 'directory-lost') {
			const open = await button('Open Nori');
			if (find('Open Tsuki 2') || find('Open Unfinished copy')) throw new Error('Recovery offered an unfinished copy');
			localStorage.setItem('probe-stage', 'confirmed');
			open.click();
		} else if (phase === 'confirmed') {
			await button('Add companion');
			const [catalog] = await getRecords('utsuwa.profiles.v1', 'records');
			const partial = catalog.profiles.find(p => p.id === localStorage.getItem('probe-partial'));
			if (!partial?.archived || partial.blocked !== 'interrupted') throw new Error('Unfinished copy was not isolated');
			if ('utsuwa.profile.' + catalog.active + '.' !== localStorage.getItem('probe-prefix')) throw new Error('Unexpected active companion');
			await compare('probe-B', localStorage.getItem('probe-prefix'));
			await compare('probe-A', localStorage.getItem('probe-copy'));
			await verify(localStorage.getItem('probe-copy'));
			await log('verified recovery after interruption and directory loss');
			await invoke('probe_done', { error: '' });
			return;
		} else throw new Error('Unknown rollback test stage');
		await until(() => false, 'navigation after ' + phase);
	}

	async function previousPersonas() {
		if (location.pathname.endsWith('robots.txt')) {
			if (surface === 'main') {
				await seedReleasedSave(false, 'Tsuki', 1);
				localStorage.setItem('utsuwa-persona-active-id', 'other');
				localStorage.setItem('probe-seeded', 'yes');
			} else await until(() => localStorage.getItem('probe-seeded'), 'first generation save');
			location.replace(surface === 'main' ? '/app/settings/persona' : '/overlay');
			return;
		}
		const language = localStorage.getItem('probe-language');
		const checkLocale = async (locale, picker, add) => {
			await log('checking ' + locale + ' after the language change');
			if (surface === 'overlay') {
				await button(picker);
				if (document.documentElement.lang !== locale) throw new Error('Overlay language did not update');
				localStorage.setItem('probe-overlay-locale', locale);
				await log('verified ' + locale + ' overlay picker');
				return;
			}
			await button(add);
			await until(() => localStorage.getItem('probe-overlay-locale') === locale, 'localized overlay ' + locale);
			if (document.documentElement.lang !== locale ||
				document.querySelector('.companion:has(.active) bdi')?.textContent !== 'Tsuki') {
				throw new Error('Language change lost the active companion');
			}
			await log('verified ' + locale + ' profile controls in both windows');
		};
		if (language === 'ja') {
			await checkLocale('ja', 'コンパニオンを切り替える、現在はTsuki', 'コンパニオンを追加');
			if (surface === 'main') await switchLanguage('ru');
			return;
		}
		if (language === 'ru') {
			await checkLocale('ru', 'Сменить компаньона, сейчас Tsuki', 'Добавить компаньона');
			if (surface === 'main') await invoke('probe_done', { error: '' });
			return;
		}
		const changed = localStorage.getItem('probe-switched');
		const name = changed ? 'Tsuki' : 'Retained second card';
		if (surface === 'overlay') {
			await active(name);
			localStorage.setItem('probe-overlay', name);
			return;
		}
		await until(() => document.querySelector('.companion:has(.active) bdi')?.textContent === name, 'active persona ' + name);
		await waitOverlay(name);
		const [catalog] = await getRecords('utsuwa.profiles.v1', 'records');
		if (!catalog.converted || catalog.profiles.length !== 2) throw new Error('Missing persona conversion');
		const tsuki = catalog.profiles.find(p => p.name === 'Tsuki');
		const personal = 'utsuwa.profile.' + tsuki.id + '.';
		if (localStorage.getItem(personal + 'utsuwa-settings') || localStorage.getItem(personal + 'utsuwa-mcp-v1')) {
			throw new Error('Original connection leaked to another persona');
		}
		for (const [db, expected] of [
			['utsuwa-db', ['Original private message', 'Other private message']],
			['utsuwa.profiles.converted-v1', ['Other private message']],
			[personal + 'utsuwa-db', ['Original private message']]
		]) {
			const turns = await getRecords(db, 'conversationTurns');
			if (JSON.stringify(turns.map(t => t.content)) !== JSON.stringify(expected)) throw new Error('Mixed legacy chats');
			if (db === 'utsuwa-db' && (turns[1].sessionId !== 72 || 'personaId' in turns[1])) {
				throw new Error('Rewrote the original session-linked message');
			}
		}
		if ((await getRecords('utsuwa-db', 'characterStates')).length !== 2 ||
			(await getRecords('utsuwa-db', 'companion')).length !== 1) throw new Error('Modified legacy data');
		if (!changed) {
			await log('verified active legacy persona and original rows, including session-linked messages');
			localStorage.setItem('probe-switched', 'yes');
			(await button('Switch to Tsuki')).click();
			return;
		}
		await log('verified separate persona histories in both windows');
		await switchLanguage('ja');
	}

	async function run() {
		if (firstRun) return firstSave();
		if (rollback) return previousRelease();
		if (legacy) return previousPersonas();
		await log('opened ' + location.pathname);
		if (location.pathname.endsWith('robots.txt')) {
			if (surface === 'main') {
				const bytes = await seedReleasedSave();
				localStorage.setItem('probe-bytes', String(bytes));
			} else await until(() => localStorage.getItem('probe-bytes'), 'the shared test origin');
			location.replace(surface === 'main' ? '/app/settings/persona' : '/overlay');
			return;
		}
		const phase = localStorage.getItem('probe-stage') || 'original';
		await log('checking ' + phase);
		if (surface === 'overlay') {
			if (phase === 'original') {
				await until(() => document.querySelector('.overlay-app'), 'overlay startup');
				localStorage.setItem('probe-overlay', 'original');
				await log('overlay ready');
			} else {
				const name = {
					added: 'Nori', restored: 'Tsuki copy', 'overlay-switch': 'Nori',
					'reset-second': 'Nori', 'restore-second': 'Nori copy'
				}[phase] ?? 'Tsuki';
				const picker = await active(name);
				localStorage.setItem('probe-overlay', name);
				if (phase === 'restored') {
					await until(() => localStorage.getItem('probe-stage') === 'overlay-switch', 'overlay switch request');
					picker.click();
					const choice = await until(() => Array.from(document.querySelectorAll('.profile-menu .choice'))
						.find(el => el.querySelector('bdi')?.textContent === 'Nori'), 'Nori in the overlay picker');
					choice.click();
					await log('requested switch from overlay');
				}
			}
			return;
		}
		if (phase === 'original') {
			await button('Add companion');
			await log('original ready');
			await waitOverlay('original');
			await verify('');
			await log('verified legacy data');
			await addLook();
			await create(false);
		} else if (phase === 'added') {
			await button('Switch to Tsuki');
			await waitOverlay('Nori');
			const [catalog] = await getRecords('utsuwa.profiles.v1', 'records');
			const prefix = 'utsuwa.profile.' + catalog.active + '.';
			if ((await getRecords(prefix + 'utsuwa-db', 'facts')).length ||
				(await getRecords(prefix + 'utsuwa-vrm', 'models')).some(value => value?.looks || value instanceof Blob) ||
				localStorage.getItem(prefix + 'utsuwa-settings') || localStorage.getItem(prefix + 'utsuwa-mcp-v1')) {
				throw new Error('Private profile state crossed into a new companion');
			}
			localStorage.setItem('probe-second', prefix);
			await fillSecondCompanion(prefix);
			await verifySecond(prefix);
			localStorage.setItem('probe-stage', 'back');
			find('Switch to Tsuki').click();
		} else if (phase === 'back') {
			await button('Switch to Nori');
			await waitOverlay('Tsuki');
			await verify('');
			localStorage.setItem('probe-stage', 'backup');
			location.replace('/app/settings/data');
			return;
		} else if (phase === 'backup') {
			await button('Restore as new companion');
			if (startupRead !== 'loaded') throw new Error('Restore preceded the character read, status ' + startupRead);
			await log('verified restore waits for a slow character read');
			localStorage.setItem('probe-stage', 'restored');
			find('Restore as new companion').click();
		} else if (phase === 'restored') {
			await button('Back up Tsuki copy');
			await waitOverlay('Tsuki copy');
			const [catalog] = await getRecords('utsuwa.profiles.v1', 'records');
			const copy = 'utsuwa.profile.' + catalog.active + '.';
			await verify(copy);
			if (localStorage.getItem(copy + 'utsuwa-paused-reminders') !== '[31]') throw new Error('Restored timer was live');
			await verify('');
			await verifySecond(localStorage.getItem('probe-second'));
			localStorage.setItem('probe-copy', copy);
			localStorage.setItem('probe-stage', 'overlay-switch');
		} else if (phase === 'overlay-switch') {
			await button('Back up Nori');
			await waitOverlay('Nori');
			await verifySecond(localStorage.getItem('probe-second'));
			(await button('Reset Nori')).click();
			const field = await until(() => document.querySelector('input[aria-label="Profile name"]'), 'reset confirmation');
			const type = text => {
				field.value = text;
				field.dispatchEvent(new Event('input', { bubbles: true }));
			};
			type('Tsuki');
			await until(() => find('Reset Nori')?.disabled, 'wrong reset name rejected');
			type('Nori');
			const confirmed = await until(() => find('Reset Nori') && !find('Reset Nori').disabled && find('Reset Nori'), 'correct name accepted');
			localStorage.removeItem('probe-overlay');
			localStorage.setItem('probe-stage', 'reset-second');
			confirmed.click();
		} else if (phase === 'reset-second') {
			await button('Back up Nori');
			await waitOverlay('Nori');
			const prefix = localStorage.getItem('probe-second');
			const [catalog] = await getRecords('utsuwa.profiles.v1', 'records');
			if (prefix !== 'utsuwa.profile.' + catalog.active + '.' || localStorage.getItem(prefix + 'utsuwa-settings') ||
				localStorage.getItem(prefix + 'utsuwa-mcp-v1')) throw new Error('Reset targeted a different companion');
			for (const table of ['facts', 'sessions', 'conversationTurns', 'reminders']) {
				if ((await getRecords(prefix + 'utsuwa-db', table)).length) throw new Error('Reset left records in ' + table);
			}
			await verify('');
			await verify(localStorage.getItem('probe-copy'));
			const restore = await until(() => Array.from(document.querySelectorAll('.setting-row'))
				.find(row => row.querySelector('bdi')?.textContent === 'Nori')
				?.querySelector('button.btn-secondary'), 'backup made before the second reset');
			localStorage.setItem('probe-stage', 'restore-second');
			restore.click();
		} else if (phase === 'restore-second') {
			await button('Back up Nori copy');
			await waitOverlay('Nori copy');
			const [catalog] = await getRecords('utsuwa.profiles.v1', 'records');
			const copy = 'utsuwa.profile.' + catalog.active + '.';
			if (copy === localStorage.getItem('probe-second')) throw new Error('Restore reused the existing profile');
			await verifySecond(copy, true);
			await verify('');
			await verify(localStorage.getItem('probe-copy'));
			await log('verified reset boundaries and paused restored actions');
			await invoke('probe_done', { error: '' });
			return;
		}
		await until(() => false, 'profile switch');
	}
}
