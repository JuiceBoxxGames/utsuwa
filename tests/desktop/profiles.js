// This test script runs only in the native test executable, before page code.
// @ts-nocheck
if (window.top === window && location.protocol !== 'about:') {
	const invoke = (command, args) => window.__TAURI_INTERNALS__.invoke(command, args);
	const log = message => invoke('probe_progress', { message: surface + ' ' + message });
	const fail = error => invoke('probe_done', { error: surface + ' ' + location.pathname + ' ' + String(error) });
	const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
	const find = label => Array.from(document.querySelectorAll('button')).find(b =>
		b.textContent.trim() === label || b.getAttribute('aria-label') === label);
	async function until(read, description) {
		const deadline = Date.now() + 40_000;
		while (Date.now() < deadline) {
			const ready = read();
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
	async function run() {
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
				const name = phase === 'added' ? 'Nori' : phase === 'restored' ? 'Tsuki copy' : 'Tsuki';
				await active(name);
				localStorage.setItem('probe-overlay', name);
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
			find('Add companion').click();
			const field = await until(() => document.querySelector('.new-companion input.settings-field'), 'creation form');
			field.value = 'Nori';
			field.dispatchEvent(new Event('input', { bubbles: true }));
			await until(() => !find('Create and switch')?.disabled && find('Create and switch'), 'enabled create');
			localStorage.setItem('probe-stage', 'added');
			find('Create and switch').click();
			await log('requested create');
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
			localStorage.setItem('probe-stage', 'restored');
			find('Restore as new companion').click();
		} else if (phase === 'restored') {
			await button('Back up Tsuki copy');
			await waitOverlay('Tsuki copy');
			const [catalog] = await getRecords('utsuwa.profiles.v1', 'records');
			await verify('utsuwa.profile.' + catalog.active + '.');
			await verify('');
			await invoke('probe_done', { error: '' });
			return;
		}
		await until(() => false, 'profile switch');
	}
}
