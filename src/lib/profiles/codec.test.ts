import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeRecord, decodeRecord } from './codec.ts';

test('backup preserves dates, optional fields, multilingual chat, embeddings and user keys', () => {
	const value = {
		firstMet: new Date('2022-10-10T12:00:00.000Z'), lastInteraction: null, missing: undefined,
		turns: ['椿', '⚡', 'щука', ['date', 'a user string']], scores: [0.125, -0.7, 0, false],
		extensions: JSON.parse('{"__proto__":{"ok":true},"date":"unknown"}')
	};
	const bytes = encodeRecord(value);
	assert.deepEqual(decodeRecord(bytes), value);
	assert.throws(() => decodeRecord(bytes.slice(0, -1)));
	assert.throws(() => encodeRecord({ keys: new Map() }));
	assert.throws(() => encodeRecord(NaN));
});
