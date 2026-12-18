import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableName, confirmedCatalog, catalogFor, updateCatalog, parseCatalog, ORIGINAL, type Profile } from './catalog.ts';
import { storageFor, listProfileTargets, STORAGE_INVENTORY } from '../db/storage-inventory.ts';

const id = '2f5b3b6d-b2d8-4002-b000-71bee34ab728';
const other: Profile = { id, name: 'Yuki', avatar: 'default-vita' };

test('the original keeps every released name, including its legacy migration keys', () => {
	const before = storageFor(ORIGINAL);
	assert.deepEqual(before, STORAGE_INVENTORY);
	assert.equal(before.indexedDb, 'utsuwa-db');
	assert.equal(before.localStorage.settings, 'utsuwa-settings');
	assert.equal(before.localStorage.legacyPersonaCards, 'utsuwa-persona-cards');
	assert.equal(before.localStorageModulePrefix, 'utsuwa-module-');
	assert.deepEqual(Object.values(before.localforage).map(s => s.name), [
		'utsuwa-vrm', 'utsuwa-keepsakes', 'utsuwa-backgrounds', 'utsuwa-animations'
	]);
});

test('profile resets and v0.23.1 resets cannot target another profile or the directory', () => {
	const original = storageFor(ORIGINAL);
	const next = storageFor(id);
	const shared = ['colorMode', 'utsuwa-overlay-locked', 'utsuwa-overlay-position', 'utsuwa-overlay-size', 'utsuwa-image-panel-rect'];
	const keys = (s: typeof original) => [...Object.values(s.localStorage), s.localStorageModulePrefix + 'speech'].filter(key => !shared.includes(key));
	const a = keys(original), b = keys(next);
	const all = [...a, ...b, ...shared, 'utsuwa.profiles.v1', 'utsuwa-unknown', 'another-app'];
	assert.deepEqual(listProfileTargets(original, all).localStorage.sort(), a.sort());
	assert.deepEqual(listProfileTargets(next, all).localStorage.sort(), b.sort());
	assert.deepEqual(b.filter(k => k.startsWith('utsuwa-') || k === 'colorMode'), []);
	assert.notEqual(original.indexedDb, next.indexedDb);
	for (const store of Object.values(next.localforage)) {
		assert.ok(!Object.values(original.localforage).some(s => s.name === store.name));
	}
	assert.equal(original.localStorage.overlaySize, next.localStorage.overlaySize);
	for (const name of Object.values(storageFor(id, 'session2').broadcast)) {
		assert.ok(!Object.values(storageFor(id, 'session1').broadcast).includes(name));
	}
	assert.throws(() => storageFor(''));
	assert.throws(() => storageFor('../original'));
});

test('a blank, ambiguous or damaged catalog never turns into an empty replacement', () => {
	const a = catalogFor('Tsuki');
	const both = updateCatalog(a, { type: 'add', profile: other });
	assert.deepEqual(parseCatalog(structuredClone(both)), both);
	for (const invalid of [null, {}, { ...both, version: 99 }, { ...both, active: 'missing' },
		{ ...both, profiles: [other] }, { ...both, profiles: [other, other, a.profiles[0]] },
		{ ...both, profiles: [{ ...other, archived: true }, a.profiles[0]] },
		{ ...both, profiles: [a.profiles[0], { ...other, id: '..' }] }]) {
		assert.throws(() => parseCatalog(invalid));
	}
	assert.throws(() => updateCatalog(a, { type: 'add', profile: { ...other, name: '  tsuki  ' } }));
	assert.throws(() => updateCatalog(a, { type: 'rename', id: ORIGINAL, name: '   ' }));
	assert.throws(() => updateCatalog(a, { type: 'activate', id }));
});

test('switching back uses new channels, rename keeps storage and archives are reversible', () => {
	const a = catalogFor('Tsuki');
	const b = updateCatalog(a, { type: 'add', profile: other });
	assert.equal(a.profiles.length, 1);
	assert.equal(b.active, id);
	assert.throws(() => updateCatalog(b, { type: 'archive', id }));
	const back = updateCatalog(b, { type: 'activate', id: ORIGINAL });
	assert.notEqual(back.activation, a.activation);
	const renamed = updateCatalog(back, { type: 'rename', id, name: '  雪  ' });
	assert.equal(renamed.profiles[1].name, '雪');
	assert.equal(renamed.profiles[1].id, other.id);
	assert.equal(renamed.activation, back.activation);
	const archived = updateCatalog(renamed, { type: 'archive', id });
	assert.throws(() => updateCatalog(archived, { type: 'activate', id }));
	assert.throws(() => updateCatalog(archived, { type: 'archive', id: ORIGINAL }));
	const restored = updateCatalog(archived, { type: 'restore', id });
	assert.equal(updateCatalog(restored, { type: 'activate', id }).active, id);
});

test('conflicting directory copies require recovery even when both pass validation', () => {
	const a = catalogFor('Tsuki');
	const b = updateCatalog(a, { type: 'add', profile: other });
	assert.deepEqual(confirmedCatalog(b, undefined), b);
	assert.deepEqual(confirmedCatalog(null, b), b);
	assert.deepEqual(confirmedCatalog(structuredClone(b), b), b);
	assert.throws(() => confirmedCatalog(b, a));
	assert.throws(() => confirmedCatalog(b, { ...b, active: ORIGINAL }));
	assert.throws(() => parseCatalog({ ...b, activation: '' }));
});

test('partly removed or interrupted profiles cannot be activated or unarchived', () => {
	const b = updateCatalog(catalogFor('Tsuki'), { type: 'add', profile: other });
	const back = updateCatalog(b, { type: 'activate', id: ORIGINAL });
	const archived = updateCatalog(back, { type: 'archive', id });
	assert.throws(() => updateCatalog(archived, { type: 'remove', id }));
	const deleting = updateCatalog(archived, { type: 'deleting', id });
	assert.throws(() => updateCatalog(deleting, { type: 'restore', id }));
	assert.throws(() => updateCatalog(deleting, { type: 'activate', id }));
	assert.equal(updateCatalog(deleting, { type: 'remove', id }).profiles.length, 1);
	const interrupted = updateCatalog(b, { type: 'archive', id: ORIGINAL });
	interrupted.profiles[0].blocked = 'interrupted';
	assert.throws(() => updateCatalog(interrupted, { type: 'restore', id: ORIGINAL }));
	assert.throws(() => updateCatalog(interrupted, { type: 'deleting', id: ORIGINAL }));
});

test('import and restore names keep complete characters even when a suffix needs room', () => {
	const prefix = '星'.repeat(63);
	assert.equal(availableName(prefix + '🌙', []), prefix);
	assert.equal(availableName(prefix + 'e\u0301', []), prefix);
	assert.equal(availableName(prefix + '   trailing', []), prefix);
	const shorter = 'я'.repeat(61);
	const existing = shorter + '🌙a';
	assert.equal(availableName(existing, [{ ...other, name: existing }]), shorter + ' 2');
	assert.equal(availableName('朝の光と夜の月 🌙', []), '朝の光と夜の月 🌙');
});
