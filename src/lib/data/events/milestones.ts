import type { EventDefinition } from '$lib/types/events';
import { m } from '../../paraglide/messages.js';

export const milestoneEvents: EventDefinition[] = [
	// First meeting
	{
		id: 'first_conversation',
		name: m.app_evt_first_conversation(),
		type: 'milestone',
		conditions: [{ type: 'total_interactions', value: 1 }],
		scene: {
			id: 'first_meeting_scene',
			intro: m.app_evt_first_conversation_intro(),
			dialogue: m.app_evt_first_conversation_dialogue()
		},
		stateChanges: { affectionDelta: 10, trustDelta: 5 },
		oneTime: true,
		priority: 100
	},

	// One week anniversary
	{
		id: 'one_week_anniversary',
		name: m.app_evt_one_week_anniversary(),
		type: 'anniversary',
		conditions: [{ type: 'days_known', value: 7 }],
		scene: {
			id: 'one_week_scene',
			intro: m.app_evt_one_week_anniversary_intro(),
			dialogue: m.app_evt_one_week_anniversary_dialogue()
		},
		stateChanges: { affectionDelta: 25, trustDelta: 10, comfortDelta: 5 },
		oneTime: true,
		priority: 80
	},

	// First deep conversation
	{
		id: 'first_deep_conversation',
		name: m.app_evt_first_deep_conversation(),
		type: 'conditional',
		conditions: [
			{ type: 'min_trust', value: 50 },
			{ type: 'relationship_stage_min', value: 'friend' }
		],
		scene: {
			id: 'opening_up_scene',
			intro: m.app_evt_first_deep_conversation_intro(),
			dialogue: m.app_evt_first_deep_conversation_dialogue(),
			choices: [
				{
					text: m.app_evt_first_deep_conversation_choice_1(),
					response: m.app_evt_first_deep_conversation_choice_1_response(),
					stateChanges: { trustDelta: 15, intimacyDelta: 10 }
				},
				{
					text: m.app_evt_first_deep_conversation_choice_2(),
					response: m.app_evt_first_deep_conversation_choice_2_response(),
					stateChanges: { trustDelta: 10, comfortDelta: 15 }
				}
			]
		},
		unlocks: ['deep_topics'],
		oneTime: true,
		priority: 70
	},

	// Shared vulnerability
	{
		id: 'shared_vulnerability',
		name: m.app_evt_shared_vulnerability(),
		type: 'conditional',
		conditions: [
			{ type: 'min_trust', value: 65 },
			{ type: 'min_intimacy', value: 40 },
			{ type: 'event_completed', value: 'first_deep_conversation' }
		],
		scene: {
			id: 'vulnerability_scene',
			intro: m.app_evt_shared_vulnerability_intro(),
			dialogue: m.app_evt_shared_vulnerability_dialogue(),
			choices: [
				{
					text: m.app_evt_shared_vulnerability_choice_1(),
					response: m.app_evt_shared_vulnerability_choice_1_response(),
					stateChanges: { affectionDelta: 30, intimacyDelta: 15, trustDelta: 10 }
				},
				{
					text: m.app_evt_shared_vulnerability_choice_2(),
					response: m.app_evt_shared_vulnerability_choice_2_response(),
					stateChanges: { affectionDelta: 20, trustDelta: 15, respectDelta: 10 }
				}
			]
		},
		oneTime: true,
		priority: 65
	},

	// One month anniversary
	{
		id: 'one_month_anniversary',
		name: m.app_evt_one_month_anniversary(),
		type: 'anniversary',
		conditions: [{ type: 'days_known', value: 30 }],
		scene: {
			id: 'one_month_scene',
			intro: m.app_evt_one_month_anniversary_intro(),
			dialogue: m.app_evt_one_month_anniversary_dialogue(),
			choices: [
				{
					text: m.app_evt_one_month_anniversary_choice_1(),
					response: m.app_evt_one_month_anniversary_choice_1_response(),
					stateChanges: { affectionDelta: 50, trustDelta: 15, comfortDelta: 20 }
				},
				{
					text: m.app_evt_one_month_anniversary_choice_2(),
					response: m.app_evt_one_month_anniversary_choice_2_response(),
					stateChanges: { affectionDelta: 40, comfortDelta: 25 }
				}
			]
		},
		oneTime: true,
		priority: 85
	},

	// 10 message streak milestone
	{
		id: 'first_long_conversation',
		name: m.app_evt_first_long_conversation(),
		type: 'milestone',
		conditions: [{ type: 'total_interactions', value: 20 }],
		scene: {
			id: 'long_convo_scene',
			dialogue: m.app_evt_first_long_conversation_dialogue()
		},
		stateChanges: { affectionDelta: 15, comfortDelta: 10 },
		oneTime: true,
		priority: 40
	},

	// 7-day streak
	{
		id: 'streak_7_days',
		name: m.app_evt_streak_7_days(),
		type: 'milestone',
		conditions: [{ type: 'consecutive_days', value: 7 }],
		scene: {
			id: 'week_streak_scene',
			intro: m.app_evt_streak_7_days_intro(),
			dialogue: m.app_evt_streak_7_days_dialogue()
		},
		stateChanges: { affectionDelta: 30, trustDelta: 10, comfortDelta: 15 },
		oneTime: true,
		priority: 60
	},

	// 30-day streak
	{
		id: 'streak_30_days',
		name: m.app_evt_streak_30_days(),
		type: 'milestone',
		conditions: [{ type: 'consecutive_days', value: 30 }],
		scene: {
			id: 'month_streak_scene',
			intro: m.app_evt_streak_30_days_intro(),
			dialogue: m.app_evt_streak_30_days_dialogue(),
			choices: [
				{
					text: m.app_evt_streak_30_days_choice_1(),
					response: m.app_evt_streak_30_days_choice_1_response(),
					stateChanges: { affectionDelta: 75, trustDelta: 20, intimacyDelta: 15 }
				},
				{
					text: m.app_evt_streak_30_days_choice_2(),
					response: m.app_evt_streak_30_days_choice_2_response(),
					stateChanges: { affectionDelta: 60, comfortDelta: 30 }
				}
			]
		},
		oneTime: true,
		priority: 90
	}
];
