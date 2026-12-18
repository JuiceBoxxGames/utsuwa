import type { Catalog } from './catalog';

export const profileSession: {
	catalog: Catalog | null;
	expectedCharacterId?: number;
	paused: boolean;
	pending: number;
} = { catalog: null, paused: false, pending: 0 };

export async function withProfileWrite<T>(work: () => Promise<T>): Promise<T> {
	if (profileSession.paused) throw new Error('Companion is switching');
	profileSession.pending++;
	try { return await work(); }
	finally { profileSession.pending--; }
}
