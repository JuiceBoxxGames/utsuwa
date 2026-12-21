export const companions = [
	{ id: 'tsuki', name: 'Tsuki', height: 1.58 },
	{ id: 'yuki', name: 'Yuki', height: 1.71 },
	{ id: 'momo', name: 'Momo', height: 1.74 }
] as const;
export type Companion = (typeof companions)[number];
export type Gesture = 'wave' | 'spin' | 'peace' | 'nod' | 'wink';

export const moods = ['happy', 'curious', 'sad', 'playful', 'frustrated'] as const;
export type Mood = (typeof moods)[number];

export function smooth(start: number, end: number, value: number) {
	const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
	return t * t * (3 - 2 * t);
}

export const chapters = ['meet', 'motion', 'expression', 'memory', 'photo', 'desktop', 'download'] as const;
export type Chapter = (typeof chapters)[number];
export type GestureAction = { chapter: Chapter; gesture: Gesture };
export type Shot = Record<Chapter, number> & { turns: number };

export function anchor(name: Chapter) {
	if (name === 'motion') return 'features';
	if (name === 'download') return 'get-utsuwa';
	return name;
}

// Continue around the back of the companion from Memory to Photo. A direct
// jump between unrelated chapters never sends the camera on a full orbit.
export function turnBetween(from: Chapter, to: Chapter) {
	if (from === 'memory' && to === 'photo') return -1;
	if (from === 'photo' && to === 'memory') return 1;
	return 0;
}

export function shot(chapter: Chapter, toward = chapter, progress = 0, turns = 0): Shot {
	const weights = {
		meet: 0, motion: 0, expression: 0, memory: 0, photo: 0, desktop: 0, download: 0,
		turns: turns + turnBetween(chapter, toward) * progress
	};
	weights[chapter] = 1 - progress;
	weights[toward] += progress;
	return weights;
}

export function chapterAt(tops: number[], scroll: number, current: number) {
	// Leave a little space around the midpoint so a slow drag can rest there.
	let i = current;
	while (i < tops.length - 1 && scroll >= tops[i] + (tops[i + 1] - tops[i]) * 0.53) i++;
	while (i > 0 && scroll < tops[i] - (tops[i] - tops[i - 1]) * 0.53) i--;
	return i;
}
