import assert from 'node:assert/strict';
import test from 'node:test';
import { chapterAt, chapters, shot, turnBetween } from './motion.ts';

test('a jump blends only the two requested shots', () => {
	const direct = shot('meet', 'download', .4);
	assert.equal(direct.meet, .6);
	assert.equal(direct.download, .4);
	assert.equal(direct.turns, 0);
	for (const chapter of chapters.slice(1, -1)) assert.equal(direct[chapter], 0);
});

test('a drag back along the orbit retraces the camera path', () => {
	const turns = turnBetween('memory', 'photo');
	assert.equal(turns, -1);
	assert.deepEqual(shot('memory', 'photo', .25), shot('photo', 'memory', .75, turns));
	assert.equal(turns + turnBetween('photo', 'memory'), 0);
});

test('scrolling across a midpoint leaves a small margin before reversing', () => {
	const tops = chapters.map((_, index) => index * 100);
	assert.equal(chapterAt(tops, 152, 1), 1);
	assert.equal(chapterAt(tops, 154, 1), 2);
	assert.equal(chapterAt(tops, 149, 2), 2);
	assert.equal(chapterAt(tops, 146, 2), 1);
	assert.equal(chapterAt(tops, 600, 0), 6);
	assert.equal(chapterAt(tops, 0, 6), 0);
});
