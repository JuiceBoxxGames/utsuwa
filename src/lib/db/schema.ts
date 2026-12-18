// Keep the oldest layout available to the recovery reader. Restoring a
// pre-v2 copy should follow the same upgrades as opening that original.
export const CURRENT_SCHEMA = 6;
export const LEGACY_STORES = {
	characterStates: '++id, &personaId, updatedAt',
	companion: '++id, &personaId',
	facts: '++id, personaId, category, importance, createdAt',
	sessions: '++id, personaId, startedAt',
	conversationTurns: '++id, personaId, sessionId, createdAt',
	completedEvents: '++id, personaId, eventId, completedAt'
};
