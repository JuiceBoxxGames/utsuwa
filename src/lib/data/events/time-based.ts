import type { EventDefinition } from '$lib/types/events';
import { m } from '../../paraglide/messages.js';

export const timeBasedEvents: EventDefinition[] = [
	// Morning greeting
	{
		id: 'morning_greeting',
		name: m.app_evt_morning_greeting(),
		type: 'conditional',
		conditions: [
			{ type: 'time_of_day', value: 'morning' },
			{ type: 'relationship_stage_min', value: 'friend' },
			{ type: 'random_chance', value: 0.3 }
		],
		scene: {
			id: 'morning_scene',
			dialogue: m.app_evt_morning_greeting_dialogue()
		},
		stateChanges: { energyDelta: 5, comfortDelta: 3 },
		cooldownDays: 1,
		oneTime: false,
		priority: 20
	},

	// Late night chat
	{
		id: 'late_night_chat',
		name: m.app_evt_late_night_chat(),
		type: 'conditional',
		conditions: [
			{ type: 'time_of_day', value: 'night' },
			{ type: 'min_trust', value: 40 },
			{ type: 'random_chance', value: 0.15 }
		],
		scene: {
			id: 'late_night_scene',
			intro: m.app_evt_late_night_chat_intro(),
			dialogue: m.app_evt_late_night_chat_dialogue()
		},
		stateChanges: { intimacyDelta: 5, trustDelta: 3 },
		cooldownDays: 2,
		oneTime: false,
		priority: 25
	},

	// Weekend relaxation
	{
		id: 'weekend_relax',
		name: m.app_evt_weekend_relax(),
		type: 'conditional',
		conditions: [
			{ type: 'day_of_week', value: 6 }, // Saturday
			{ type: 'relationship_stage_min', value: 'friend' },
			{ type: 'random_chance', value: 0.2 }
		],
		scene: {
			id: 'weekend_scene',
			dialogue: m.app_evt_weekend_relax_dialogue()
		},
		stateChanges: { comfortDelta: 5 },
		cooldownDays: 7,
		oneTime: false,
		priority: 18
	},

	// Evening wind down
	{
		id: 'evening_wind_down',
		name: m.app_evt_evening_wind_down(),
		type: 'conditional',
		conditions: [
			{ type: 'time_of_day', value: 'evening' },
			{ type: 'min_comfort', value: 30 },
			{ type: 'random_chance', value: 0.1 }
		],
		scene: {
			id: 'evening_scene',
			dialogue: m.app_evt_evening_wind_down_dialogue()
		},
		stateChanges: { comfortDelta: 5 },
		cooldownDays: 2,
		oneTime: false,
		priority: 15
	},

	// Coming back after absence
	{
		id: 'return_after_absence',
		name: m.app_evt_return_after_absence(),
		type: 'conditional',
		conditions: [
			{ type: 'hours_since_last_interaction_min', value: 72 },
			{ type: 'total_interactions', value: 10 }
		],
		scene: {
			id: 'return_scene',
			intro: m.app_evt_return_after_absence_intro(),
			dialogue: m.app_evt_return_after_absence_dialogue()
		},
		stateChanges: { affectionDelta: 10, comfortDelta: -5 },
		cooldownDays: 4,
		oneTime: false,
		priority: 45
	},

	// Romantic good morning (for dating+)
	{
		id: 'romantic_morning',
		name: m.app_evt_romantic_morning(),
		type: 'conditional',
		conditions: [
			{ type: 'time_of_day', value: 'morning' },
			{ type: 'relationship_stage_min', value: 'dating' },
			{ type: 'random_chance', value: 0.2 }
		],
		scene: {
			id: 'romantic_morning_scene',
			dialogue: m.app_evt_romantic_morning_dialogue()
		},
		stateChanges: { affectionDelta: 10, intimacyDelta: 5 },
		cooldownDays: 2,
		oneTime: false,
		priority: 30
	},

	// Late night romantic
	{
		id: 'romantic_night',
		name: m.app_evt_romantic_night(),
		type: 'conditional',
		conditions: [
			{ type: 'time_of_day', value: 'night' },
			{ type: 'relationship_stage_min', value: 'dating' },
			{ type: 'random_chance', value: 0.15 }
		],
		scene: {
			id: 'romantic_night_scene',
			dialogue: m.app_evt_romantic_night_dialogue()
		},
		stateChanges: { affectionDelta: 15, intimacyDelta: 8, comfortDelta: 5 },
		cooldownDays: 2,
		oneTime: false,
		priority: 35
	}
];
