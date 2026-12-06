import type { EventDefinition } from '$lib/types/events';
import { m } from '../../paraglide/messages.js';

export const randomEvents: EventDefinition[] = [
	// Random deep question
	{
		id: 'random_question_deep',
		name: m.app_evt_random_question_deep(),
		type: 'random',
		conditions: [
			{ type: 'min_trust', value: 50 },
			{ type: 'random_chance', value: 0.08 }
		],
		scene: {
			id: 'deep_question_scene',
			dialogue: m.app_evt_random_question_deep_dialogue()
		},
		cooldownDays: 5,
		oneTime: false,
		priority: 30
	},

	// Spontaneous compliment
	{
		id: 'random_compliment',
		name: m.app_evt_random_compliment(),
		type: 'random',
		conditions: [
			{ type: 'min_affection', value: 200 },
			{ type: 'random_chance', value: 0.1 },
			{ type: 'mood_is', value: 'happy' }
		],
		scene: {
			id: 'compliment_scene',
			dialogue: m.app_evt_random_compliment_dialogue()
		},
		stateChanges: { affectionDelta: 5, comfortDelta: 3 },
		cooldownDays: 3,
		oneTime: false,
		priority: 20
	},

	// Random memory
	{
		id: 'random_memory',
		name: m.app_evt_random_memory(),
		type: 'random',
		conditions: [
			{ type: 'min_affection', value: 300 },
			{ type: 'total_interactions', value: 30 },
			{ type: 'random_chance', value: 0.07 }
		],
		scene: {
			id: 'memory_scene',
			dialogue: m.app_evt_random_memory_dialogue()
		},
		stateChanges: { comfortDelta: 5, intimacyDelta: 3 },
		cooldownDays: 7,
		oneTime: false,
		priority: 25
	},

	// Playful tease
	{
		id: 'random_tease',
		name: m.app_evt_random_tease(),
		type: 'random',
		conditions: [
			{ type: 'relationship_stage_min', value: 'friend' },
			{ type: 'mood_is', value: 'playful' },
			{ type: 'random_chance', value: 0.12 }
		],
		scene: {
			id: 'tease_scene',
			dialogue: m.app_evt_random_tease_dialogue()
		},
		stateChanges: { affectionDelta: 3 },
		cooldownDays: 2,
		oneTime: false,
		priority: 15
	},

	// Curious about you
	{
		id: 'random_curious',
		name: m.app_evt_random_curious(),
		type: 'random',
		conditions: [
			{ type: 'relationship_stage_min', value: 'acquaintance' },
			{ type: 'mood_is', value: 'curious' },
			{ type: 'random_chance', value: 0.1 }
		],
		scene: {
			id: 'curious_scene',
			dialogue: m.app_evt_random_curious_dialogue()
		},
		cooldownDays: 4,
		oneTime: false,
		priority: 25
	},

	// Sharing a thought
	{
		id: 'random_thought',
		name: m.app_evt_random_thought(),
		type: 'random',
		conditions: [
			{ type: 'min_trust', value: 40 },
			{ type: 'random_chance', value: 0.06 }
		],
		scene: {
			id: 'thought_scene',
			dialogue: m.app_evt_random_thought_dialogue()
		},
		stateChanges: { intimacyDelta: 5, trustDelta: 3 },
		cooldownDays: 6,
		oneTime: false,
		priority: 28
	},

	// Low energy random
	{
		id: 'random_tired',
		name: m.app_evt_random_tired(),
		type: 'random',
		conditions: [
			{ type: 'max_energy', value: 30 },
			{ type: 'relationship_stage_min', value: 'friend' },
			{ type: 'random_chance', value: 0.15 }
		],
		scene: {
			id: 'tired_scene',
			dialogue: m.app_evt_random_tired_dialogue()
		},
		stateChanges: { comfortDelta: 5 },
		cooldownDays: 2,
		oneTime: false,
		priority: 18
	}
];
