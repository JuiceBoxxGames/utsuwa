import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyIndex, legacyOwner } from './legacy.ts';

test('ownership follows a legacy session across pages without adding a default persona', () => {
	const index = legacyIndex();
	const message = { id: 2, sessionId: 41 };
	index.collect('conversationTurns', [message]);
	index.collect('sessions', [{ id: 41, personaId: 'a' }]);
	index.collect('sessions', [{ id: 42, personaId: 'b' }]);
	index.collect('conversationTurns', [{ id: 3, sessionId: 42, personaId: 'b' }]);
	const { personas, sessionOwners } = index.finish(null, 'b');
	assert.deepEqual(personas.map(p => p.id), ['b', 'a']);
	assert.deepEqual(sessionOwners, [[41, 'a']]);
	assert.equal(legacyOwner('conversationTurns', message, new Map(sessionOwners)), 'a');
	assert.deepEqual(message, { id: 2, sessionId: 41 });
	assert.throws(() => legacyOwner('conversationTurns', message, new Map()), /Missing/);
	assert.throws(() => legacyOwner('conversationTurns', { ...message, personaId: 'b' }, new Map(sessionOwners)), /Conflicting/);
});

test('a tagged turn identifies its session and sibling turns even if it arrives last', () => {
	const index = legacyIndex();
	index.collect('sessions', [{ id: 8 }]);
	index.collect('conversationTurns', [{ sessionId: 8, personaId: '' }]);
	index.collect('conversationTurns', [{ sessionId: 8, personaId: 'friend' }]);
	const links = new Map(index.finish(null, null).sessionOwners);
	assert.equal(legacyOwner('sessions', { id: 8 }, links), 'friend');
	assert.equal(legacyOwner('conversationTurns', { sessionId: 8 }, links), 'friend');
	assert.equal(legacyOwner('completedEvents', { id: 8 }, links), 'default');
});

test('legacy conversion rejects contradictory owners before the directory is published', () => {
	const index = legacyIndex();
	index.collect('sessions', [{ id: 4, personaId: 'a' }]);
	assert.throws(() => index.collect('conversationTurns', [{ sessionId: 4, personaId: 'b' }]), /Conflicting/);
	assert.throws(() => index.collect('conversationTurns', [{ sessionId: '4' }]), /Invalid/);
	assert.throws(() => index.collect('sessions', [{ id: 5, personaId: {} }]), /Invalid/);
});
