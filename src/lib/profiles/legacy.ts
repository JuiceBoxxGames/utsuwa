import { createDefaultCharacterState } from '../engine/character-defaults.ts';

type Row = Record<string, unknown>;
export type LegacyPersona = { id: string; name: string; card?: Row };

export class LegacySessionConflict extends Error {}

// A session and its turns can arrive on different pages, in either order.
// Keep the original records intact and index only the links needed to resolve
// missing IDs. A conflicting link must never move a message to another companion.
function declaredOwner(row: Row) {
	const id = row.personaId;
	if (id == null || id === '') return undefined;
	if (typeof id !== 'string') throw new Error('Invalid legacy persona');
	return id;
}

function sessionKey(table: string, row: Row) {
	const id = table === 'sessions' ? row.id : table === 'conversationTurns' ? row.sessionId : undefined;
	if (id == null) return undefined;
	if (typeof id !== 'number' || !Number.isSafeInteger(id)) throw new Error('Invalid legacy session');
	return id;
}

export function legacyOwner(table: string, row: Row, links: ReadonlyMap<number, string>) {
	const owner = declaredOwner(row);
	const key = sessionKey(table, row);
	if (key === undefined) return owner ?? 'default';
	const linked = links.get(key);
	if (owner && linked && owner !== linked) throw new LegacySessionConflict('Conflicting legacy session owners');
	const id = owner ?? linked;
	if (!id) throw new Error('Missing legacy session owner');
	return id;
}

export function legacyIndex() {
	const names = new Map<string, string>();
	const sessions = new Map<number, string>();
	const missing = new Set<number>();

	function collect(table: string, rows: Row[]) {
		for (const row of rows) {
			const owner = declaredOwner(row);
			const key = sessionKey(table, row);
			if (key !== undefined) {
				if (!owner) {
					missing.add(key);
					continue;
				}
				const known = sessions.get(key);
				if (known && known !== owner) throw new LegacySessionConflict('Conflicting legacy session owners');
				sessions.set(key, owner);
			}
			const id = owner ?? 'default';
			if (!names.has(id)) names.set(id, '');
			if (table === 'characterStates' && typeof row.name === 'string') names.set(id, row.name);
		}
	}

	function finish(raw: string | null, active: string | null) {
		const sessionOwners: [number, string][] = [];
		for (const key of missing) {
			const id = sessions.get(key) ?? 'default';
			if (!names.has(id)) names.set(id, '');
			sessionOwners.push([key, id]);
		}
		return { personas: legacyPersonas(names, raw, active), sessionOwners };
	}

	return { collect, finish };
}

function legacyPersonas(owners: Map<string, string>, raw: string | null, active: string | null) {
	const cards: Record<string, Row> = raw ? JSON.parse(raw) : {};
	if (!cards || typeof cards !== 'object' || Array.isArray(cards)) throw new Error('Invalid persona cards');
	const ids = new Set([...owners.keys(), ...Object.keys(cards)]);
	if (!ids.size) ids.add('default');
	const first = active && ids.has(active) ? active : ids.has('default') ? 'default' : [...ids][0];
	ids.delete(first);
	return [first, ...ids].map(id => {
		const card = Object.hasOwn(cards, id) ? cards[id] : undefined;
		if (card !== undefined && (!card || typeof card !== 'object' || Array.isArray(card))) {
			throw new Error('Unreadable persona card');
		}
		const name = typeof card?.name === 'string' && card.name.trim() ? card.name : owners.get(id) || 'Utsuwa';
		return { id, name, card };
	});
}

export function legacyCharacter(persona: LegacyPersona, state: Row | undefined, timestamp: number) {
	const defaults = createDefaultCharacterState();
	const { personaId: _owner, ...saved } = state ?? { id: 1 };
	const { card } = persona;
	const prompt = card?.systemPrompt ?? saved.systemPrompt;
	return {
		...defaults,
		firstMet: new Date(timestamp), createdAt: new Date(timestamp), updatedAt: new Date(timestamp),
		...saved,
		name: persona.name,
		systemPrompt: typeof prompt === 'string' ? prompt : defaults.systemPrompt,
		extensions: card?.extensions ?? saved.extensions ?? {}
	};
}
