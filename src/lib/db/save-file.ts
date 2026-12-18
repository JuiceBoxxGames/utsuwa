import type { CharacterState } from '$lib/types/character';
import type { Fact, SessionSummary, ConversationTurn } from '$lib/types/memory';
import type { CompletedEventRecord } from '$lib/types/events';

export const SAVE_FILE_VERSION = '2.0';

// V2 SaveFile - single companion architecture
export interface SaveFile {
	version: string;
	exportedAt: string;
	appVersion: string;
	data: {
		character: CharacterState; // Single unified character (persona + stats)
		facts: Fact[];
		sessions: SessionSummary[];
		conversationTurns: ConversationTurn[];
		completedEvents: CompletedEventRecord[];
	};
}

// Legacy V1 SaveFile for import compatibility
export interface LegacySaveFile {
	version: string;
	exportedAt: string;
	appVersion?: string;
	data: {
		characterStates?: Array<Record<string, unknown>>;
		companion?: Array<Record<string, unknown>>;
		facts: Array<Record<string, unknown>>;
		sessions: Array<Record<string, unknown>>;
		conversationTurns: Array<Record<string, unknown>>;
		completedEvents: Array<Record<string, unknown>>;
		personas?: Array<Record<string, unknown>>;
	};
}

type Row = Record<string, unknown>;
const object = (value: unknown): value is Row =>
	!!value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);
const strings = (value: unknown) => Array.isArray(value) && value.every(s => typeof s === 'string');
const id = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
function date(value: unknown) {
	if (!(value instanceof Date || typeof value === 'string' || typeof value === 'number')) return null;
	const result = new Date(value);
	return Number.isFinite(result.getTime()) ? result : null;
}

// Normalize just the fields the app uses as timestamps. A date-like message,
// persona extension or summary must survive a JSON round trip as plain text.
function dates(row: Row, required: string[], optional: string[]) {
	for (const key of [...required, ...optional]) {
		if (row[key] == null && optional.includes(key)) continue;
		const value = date(row[key]);
		if (!value) return false;
		row[key] = value;
	}
	return true;
}

function validPersona(value: unknown): value is Row {
	return object(value) && typeof value.name === 'string' &&
		(value.systemPrompt === undefined || typeof value.systemPrompt === 'string') &&
		(value.customSystemPrompt === undefined || typeof value.customSystemPrompt === 'string') &&
		(value.extensions === undefined || object(value.extensions));
}

function validState(row: Row, legacy: boolean) {
	if (legacy && !validPersona({ ...row, name: row.name ?? '' })) return false;
	if (legacy && row.firstMet == null && !Number.isFinite(row.energy) && !Number.isFinite(row.affection)) return false;
	const required = ['firstMet', 'createdAt', 'updatedAt'];
	if (!dates(row, legacy ? [] : required, ['lastInteraction', 'lastDecayAt', ...(legacy ? required : [])])) return false;
	if (!legacy && (!validPersona(row) || typeof row.systemPrompt !== 'string' ||
		(row.appMode !== 'companion' && row.appMode !== 'dating_sim') || typeof row.relationshipStage !== 'string')) return false;
	if ((!legacy || row.mood !== undefined) &&
		(!object(row.mood) || typeof row.mood.primary !== 'string' || !Number.isFinite(row.mood.intensity) ||
			!strings(row.mood.causes))) return false;
	if (!legacy || row.personality !== undefined) {
		const personality = row.personality;
		if (!object(personality) || !['openness', 'warmth', 'assertiveness', 'playfulness', 'sensitivity']
			.every(key => Number.isFinite(personality[key]))) return false;
	}
	if ((!legacy || row.completedEvents !== undefined) && !strings(row.completedEvents)) return false;
	return ['energy', 'affection', 'trust', 'intimacy', 'comfort', 'respect', 'daysKnown',
		'totalInteractions', 'currentStreak', 'longestStreak'].every(key =>
		(legacy && row[key] === undefined) || Number.isFinite(row[key]));
}

// An unsupported version or empty legacy payload must never reach a replace
// transaction. Keep the preview and the eventual import on the same snapshot.
export function validateSaveFile(json: unknown): SaveFile | LegacySaveFile | null {
	if (!object(json) || typeof json.exportedAt !== 'string' || !date(json.exportedAt) ||
		!object(json.data) || (json.version !== '1.0' && json.version !== SAVE_FILE_VERSION)) return null;
	const data = structuredClone(json.data);
	if (json.version === SAVE_FILE_VERSION) {
		if (!object(data.character) || !validState(data.character, false)) return null;
	} else {
		const { characterStates = [], personas = [] } = data;
		if (!Array.isArray(characterStates) || !Array.isArray(personas) || (!characterStates.length && !personas.length) ||
			!personas.every(validPersona) || !characterStates.every(row => object(row) && validState(row, true))) return null;
	}
	const { facts, sessions, conversationTurns, completedEvents } = data;
	if (!Array.isArray(facts) || !Array.isArray(sessions) || !Array.isArray(conversationTurns) ||
		!Array.isArray(completedEvents)) return null;
	const sessionIds = new Set<number>();
	for (const row of sessions) {
		if (!object(row) || !dates(row, ['startedAt'], ['endedAt']) ||
			(row.keyTopics !== undefined && !strings(row.keyTopics)) ||
			(row.summary !== undefined && typeof row.summary !== 'string')) return null;
		if (row.id !== undefined) {
			if (!id(row.id) || sessionIds.has(row.id)) return null;
			sessionIds.add(row.id);
		}
	}
	for (const row of facts) {
		if (!object(row) || typeof row.content !== 'string' || typeof row.category !== 'string' ||
			!dates(row, ['createdAt'], ['lastAccessed'])) return null;
		delete row.id;
		delete row.embedding;
	}
	for (const row of conversationTurns) {
		if (!object(row) || typeof row.content !== 'string' || (row.role !== 'user' && row.role !== 'assistant') ||
			(row.sessionId !== undefined && !id(row.sessionId)) || !dates(row, ['createdAt'], [])) return null;
		delete row.id;
	}
	for (const row of completedEvents) {
		if (!object(row) || typeof row.eventId !== 'string' || !dates(row, ['completedAt'], [])) return null;
		delete row.id;
	}
	return { ...json, data } as SaveFile | LegacySaveFile;
}

function legacyId(value: unknown) {
	if (value == null || value === '') return '';
	if (typeof value === 'string' || id(value)) return String(value);
	return null;
}

// Old exports could contain several character cards. Match by ID even when
// their order differs from the states. If ownership is unclear, stop before
// showing an import action or starting a write transaction.
export function saveFileChoices(json: unknown): (SaveFile | LegacySaveFile)[] {
	const file = validateSaveFile(json);
	if (!file) return [];
	if (file.version === SAVE_FILE_VERSION) return [file];

	const { personas = [], characterStates = [], ...rows } = (file as LegacySaveFile).data;
	const tables = ['sessions', 'conversationTurns', 'facts', 'completedEvents'] as const;
	const owners = new Set<string>();
	for (const card of personas) {
		const key = legacyId(card.personaId ?? card.id);
		if (key === null) return [];
		if (key) owners.add(key);
	}
	for (const table of [characterStates, ...tables.map(key => rows[key])]) {
		for (const row of table) {
			const key = legacyId(row.personaId);
			if (key === null) return [];
			if (key) owners.add(key);
		}
	}

	const only = owners.size < 2 ? [...owners][0] ?? 'default' : undefined;
	const groups = new Map<string, LegacySaveFile['data']>();
	for (const [table, list] of [['personas', personas], ['characterStates', characterStates]] as const) {
		for (const row of list) {
			const key = legacyId(row.personaId ?? (table === 'personas' ? row.id : undefined)) || only;
			if (!key) return [];
			const group: LegacySaveFile['data'] = groups.get(key) ?? { facts: [], sessions: [], conversationTurns: [], completedEvents: [] };
			if (group[table]) return [];
			group[table] = [row];
			groups.set(key, group);
		}
	}

	const sessions = new Map<number, string>();
	for (const table of tables) {
		for (const { personaId, ...row } of rows[table]) {
			const session = table === 'conversationTurns' && id(row.sessionId) ? sessions.get(row.sessionId) : undefined;
			const key = legacyId(personaId) || session || only;
			if (!key || (session && session !== key)) return [];
			const group = groups.get(key);
			if (!group) return [];
			if (table === 'sessions' && id(row.id)) sessions.set(row.id, key);
			group[table].push(row);
		}
	}
	return Array.from(groups.values(), data => ({ ...file, data }));
}
