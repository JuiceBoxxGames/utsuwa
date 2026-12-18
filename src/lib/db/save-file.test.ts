import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultCharacterState } from '../engine/character-defaults.ts';
import { saveFileChoices, validateSaveFile } from './save-file.ts';

const stamp = '2026-12-01T12:30:45.000Z';
function fixture() {
	return {
		version: '2.0', exportedAt: stamp,
		data: {
			character: { ...createDefaultCharacterState(), name: 'Haku', extensions: { example: stamp } },
			facts: [{ id: 22, content: stamp, category: 'user', createdAt: stamp, embedding: [0.1, 0.2] }],
			sessions: [{ id: 4, startedAt: stamp, endedAt: stamp, keyTopics: ['birds'] }],
			conversationTurns: [{ content: 'Hello', role: 'user', createdAt: stamp, sessionId: 4 }],
			completedEvents: [{ eventId: 'met', completedAt: stamp }]
		}
	};
}

test('JSON restores indexed dates and session links without changing dates in user text', () => {
	const raw = JSON.parse(JSON.stringify(fixture()));
	const result = validateSaveFile(raw);
	assert.ok(result && 'character' in result.data);
	const data = result.data;
	assert.equal(data.character.firstMet instanceof Date, true);
	assert.equal(data.character.extensions.example, stamp);
	assert.equal(data.facts[0].content, stamp);
	assert.equal(data.facts[0].createdAt.toISOString(), stamp);
	assert.equal(data.facts[0].id, undefined);
	assert.equal(data.facts[0].embedding, undefined);
	assert.equal(data.sessions[0].endedAt?.toISOString(), stamp);
	assert.equal(data.conversationTurns[0].createdAt.toISOString(), stamp);
	assert.equal(data.conversationTurns[0].sessionId, data.sessions[0].id);
	assert.equal(data.completedEvents[0].completedAt.toISOString(), stamp);
	assert.equal(raw.data.facts[0].id, 22);
	assert.deepEqual(validateSaveFile(result), result);
});

test('unknown or incomplete saves cannot be mistaken for a legacy import', () => {
	const valid = fixture();
	for (const version of ['', '0', '1.0', '2.bad', '2.1', '3.0']) {
		assert.equal(validateSaveFile({ ...valid, version }), null);
	}
	for (const fields of [
		{ character: {} },
		{ character: { ...valid.data.character, firstMet: 'bad date' } },
		{ character: { ...valid.data.character, mood: [] } },
		{ character: { ...valid.data.character, completedEvents: [false] } },
		{ character: { ...valid.data.character, name: {} } },
		{ facts: [{}] },
		{ sessions: [null] },
		{ sessions: [...valid.data.sessions, ...valid.data.sessions] },
		{ conversationTurns: [{ ...valid.data.conversationTurns[0], role: 'system' }] },
		{ completedEvents: [{ eventId: 'missing-time' }] }
	]) {
		assert.equal(validateSaveFile({ ...valid, data: { ...valid.data, ...fields } }), null);
	}
});

test('legacy saves can have a persona or an old state, including sessions without IDs', () => {
	const { character, ...legacy } = fixture().data;
	const check = (extra: object) => validateSaveFile({
		version: '1.0', exportedAt: stamp, data: { ...legacy, sessions: [{ startedAt: stamp }], ...extra }
	});
	assert.ok(check({ personas: [{ name: character.name }] }));
	assert.ok(check({ characterStates: [{ firstMet: stamp, affection: 250 }] }));
	assert.equal(check({ personas: [], characterStates: [] }), null);
	assert.equal(check({ personas: [null] }), null);
	assert.equal(check({ characterStates: [{}] }), null);
});

function multiPersona() {
	return {
		version: '1.0', exportedAt: stamp,
		data: {
			personas: [{ id: 'blue', name: 'Same name' }, { id: 'red', name: 'Same name' }],
			characterStates: [{ personaId: 'red', affection: 34 }, { personaId: 'blue', affection: 67 }],
			facts: [{ content: 'Private', category: 'user', createdAt: stamp, personaId: 'red' }],
			sessions: [{ personaId: 'blue', id: 4, startedAt: stamp }],
			conversationTurns: [{ content: 'Hello', role: 'user', createdAt: stamp, sessionId: 4 }],
			completedEvents: [{ personaId: 'blue', eventId: 'first', completedAt: stamp }]
		}
	};
}

test('the legacy picker matches cards, sessions and memories by ID, independent of names and order', () => {
	const value = multiPersona();
	const [blue, red] = saveFileChoices(value);
	assert.ok('characterStates' in blue.data && 'characterStates' in red.data);
	assert.equal(blue.data.characterStates?.[0].affection, 67);
	assert.equal(red.data.characterStates?.[0].affection, 34);
	assert.equal(blue.data.facts.length, 0);
	assert.equal(red.data.facts[0].content, 'Private');
	assert.equal(blue.data.conversationTurns[0].sessionId, blue.data.sessions[0].id);
	assert.equal(red.data.conversationTurns.length, 0);
	assert.equal(blue.data.completedEvents.length, 1);
	assert.equal(red.data.completedEvents.length, 0);
	assert.deepEqual(saveFileChoices(blue), [blue]);
	assert.deepEqual(saveFileChoices(red), [red]);
	assert.equal(value.data.facts[0].personaId, 'red');
});

test('a multi-persona JSON import refuses ambiguous or contradictory ownership', () => {
	const file = multiPersona();
	const data = file.data;
	for (const invalid of [
		{ personas: [{ name: 'Blue' }, { name: 'Red' }] },
		{ personas: [data.personas[0], data.personas[0]] },
		{ characterStates: [...data.characterStates, data.characterStates[0]] },
		{ facts: [{ ...data.facts[0], personaId: undefined }] },
		{ facts: [{ ...data.facts[0], personaId: 'unknown' }] },
		{ conversationTurns: [{ ...data.conversationTurns[0], personaId: 'red' }] },
		{ sessions: [] },
		{ characterStates: [{ personaId: 'red', affection: 5, name: { malformed: true } }] }
	]) {
		assert.deepEqual(saveFileChoices({ ...file, data: { ...data, ...invalid } }), []);
	}
	assert.equal(saveFileChoices(fixture()).length, 1);
	assert.equal(saveFileChoices({ ...file, data: { ...fixture().data, personas: [{ name: 'Solo' }] } }).length, 1);
});
