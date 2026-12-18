import { createDefaultCharacterState } from '../engine/character-defaults.ts';

type Row = Record<string, unknown>;
export type LegacyPersona = { id: string; name: string; card?: Row };

// Only old version 1 stores had persona IDs. Keep records with no owner
// together in the old default persona. Never use names as storage keys.
export function owner(row: Row) {
	const id = row.personaId;
	if (id == null || id === '') return 'default';
	if (typeof id !== 'string') throw new Error('Invalid legacy persona');
	return id;
}

export function legacyPersonas(owners: Map<string, string>, raw: string | null, active: string | null) {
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
