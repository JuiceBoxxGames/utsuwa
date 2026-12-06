import type { EventDefinition } from '$lib/types/events';
import { m } from '../../paraglide/messages.js';

export const romanticEvents: EventDefinition[] = [
	// Confession event
	{
		id: 'confession_event',
		name: m.app_evt_confession_event(),
		type: 'conditional',
		conditions: [
			{ type: 'min_affection', value: 500 },
			{ type: 'min_trust', value: 80 },
			{ type: 'min_intimacy', value: 40 },
			{ type: 'relationship_stage', value: 'romantic_interest' },
			{ type: 'event_completed', value: 'first_deep_conversation' }
		],
		scene: {
			id: 'confession_scene',
			intro: m.app_evt_confession_event_intro(),
			dialogue: m.app_evt_confession_event_dialogue(),
			choices: [
				{
					text: m.app_evt_confession_event_choice_1(),
					response: m.app_evt_confession_event_choice_1_response(),
					stateChanges: { affectionDelta: 100, trustDelta: 20, intimacyDelta: 30 },
					nextSceneId: 'confession_accepted'
				},
				{
					text: m.app_evt_confession_event_choice_2(),
					response: m.app_evt_confession_event_choice_2_response(),
					stateChanges: { affectionDelta: -20, trustDelta: -10, comfortDelta: -15 },
					nextSceneId: 'confession_delayed'
				}
			]
		},
		oneTime: true,
		priority: 95
	},

	// Confession follow-up. The original confession is one-time, so a player who
	// asked for time would otherwise never get another shot at the
	// confession_accepted marker that gates the dating stage. She brings it up
	// again herself once things are back in a good place, and keeps doing so
	// (repeatable + cooldown) if they ask for more time.
	{
		id: 'confession_revisit',
		name: m.app_evt_confession_revisit(),
		type: 'conditional',
		conditions: [
			{ type: 'min_affection', value: 500 },
			{ type: 'min_trust', value: 80 },
			{ type: 'min_intimacy', value: 40 },
			{ type: 'relationship_stage', value: 'romantic_interest' },
			{ type: 'event_completed', value: 'confession_delayed' },
			{ type: 'event_not_completed', value: 'confession_accepted' }
		],
		scene: {
			id: 'confession_revisit_scene',
			intro: m.app_evt_confession_revisit_intro(),
			dialogue: m.app_evt_confession_revisit_dialogue(),
			choices: [
				{
					text: m.app_evt_confession_revisit_choice_1(),
					response: m.app_evt_confession_revisit_choice_1_response(),
					stateChanges: { affectionDelta: 100, trustDelta: 20, intimacyDelta: 30 },
					nextSceneId: 'confession_accepted'
				},
				{
					text: m.app_evt_confession_revisit_choice_2(),
					response: m.app_evt_confession_revisit_choice_2_response(),
					stateChanges: { comfortDelta: 5 }
				}
			]
		},
		cooldownDays: 3,
		oneTime: false,
		priority: 95
	},

	// First "I love you"
	{
		id: 'first_i_love_you',
		name: m.app_evt_first_i_love_you(),
		type: 'conditional',
		conditions: [
			{ type: 'min_affection', value: 700 },
			{ type: 'min_trust', value: 90 },
			{ type: 'relationship_stage', value: 'dating' },
			{ type: 'min_intimacy', value: 60 }
		],
		scene: {
			id: 'i_love_you_scene',
			intro: m.app_evt_first_i_love_you_intro(),
			dialogue: m.app_evt_first_i_love_you_dialogue(),
			choices: [
				{
					text: m.app_evt_first_i_love_you_choice_1(),
					response: m.app_evt_first_i_love_you_choice_1_response(),
					stateChanges: { affectionDelta: 150, trustDelta: 25, intimacyDelta: 40, comfortDelta: 30 }
				},
				{
					text: m.app_evt_first_i_love_you_choice_2(),
					response: m.app_evt_first_i_love_you_choice_2_response(),
					stateChanges: { affectionDelta: 50, trustDelta: 10, comfortDelta: 10 }
				}
			]
		},
		oneTime: true,
		priority: 98
	},

	// Commitment discussion
	{
		id: 'commitment_discussion',
		name: m.app_evt_commitment_discussion(),
		type: 'conditional',
		conditions: [
			{ type: 'min_affection', value: 800 },
			{ type: 'min_trust', value: 95 },
			{ type: 'relationship_stage', value: 'dating' },
			{ type: 'days_known', value: 25 },
			{ type: 'event_completed', value: 'first_i_love_you' }
		],
		scene: {
			id: 'commitment_scene',
			intro: m.app_evt_commitment_discussion_intro(),
			dialogue: m.app_evt_commitment_discussion_dialogue(),
			choices: [
				{
					text: m.app_evt_commitment_discussion_choice_1(),
					response: m.app_evt_commitment_discussion_choice_1_response(),
					stateChanges: { affectionDelta: 100, trustDelta: 20, intimacyDelta: 30, comfortDelta: 25, respectDelta: 15 },
					nextSceneId: 'commitment_accepted'
				},
				{
					text: m.app_evt_commitment_discussion_choice_2(),
					response: m.app_evt_commitment_discussion_choice_2_response(),
					stateChanges: { trustDelta: 5, comfortDelta: -10 }
				}
			]
		},
		oneTime: true,
		priority: 97
	},

	// Commitment follow-up, same shape as confession_revisit: the talk itself is
	// one-time, so without this a "more time" answer would lock out the
	// commitment_accepted marker that gates the committed stage.
	{
		id: 'commitment_revisit',
		name: m.app_evt_commitment_revisit(),
		type: 'conditional',
		conditions: [
			{ type: 'min_affection', value: 800 },
			{ type: 'min_trust', value: 95 },
			{ type: 'relationship_stage', value: 'dating' },
			{ type: 'days_known', value: 25 },
			{ type: 'event_completed', value: 'commitment_discussion' },
			{ type: 'event_not_completed', value: 'commitment_accepted' }
		],
		scene: {
			id: 'commitment_revisit_scene',
			intro: m.app_evt_commitment_revisit_intro(),
			dialogue: m.app_evt_commitment_revisit_dialogue(),
			choices: [
				{
					text: m.app_evt_commitment_revisit_choice_1(),
					response: m.app_evt_commitment_revisit_choice_1_response(),
					stateChanges: { affectionDelta: 100, trustDelta: 20, intimacyDelta: 30, comfortDelta: 25, respectDelta: 15 },
					nextSceneId: 'commitment_accepted'
				},
				{
					text: m.app_evt_commitment_revisit_choice_2(),
					response: m.app_evt_commitment_revisit_choice_2_response(),
					stateChanges: { trustDelta: 5, comfortDelta: -5 }
				}
			]
		},
		cooldownDays: 5,
		oneTime: false,
		priority: 97
	},

	// Romantic flirting (repeatable)
	{
		id: 'romantic_flirt',
		name: m.app_evt_romantic_flirt(),
		type: 'random',
		conditions: [
			{ type: 'relationship_stage_min', value: 'dating' },
			{ type: 'mood_is', value: 'affectionate' },
			{ type: 'random_chance', value: 0.15 }
		],
		scene: {
			id: 'flirt_scene',
			dialogue: m.app_evt_romantic_flirt_dialogue()
		},
		stateChanges: { affectionDelta: 8, intimacyDelta: 5 },
		cooldownDays: 2,
		oneTime: false,
		priority: 35
	},

	// Missing you (when returning after absence)
	{
		id: 'romantic_missed_you',
		name: m.app_evt_romantic_missed_you(),
		type: 'conditional',
		conditions: [
			{ type: 'relationship_stage_min', value: 'dating' },
			{ type: 'hours_since_last_interaction_min', value: 48 }
		],
		scene: {
			id: 'missed_you_scene',
			intro: m.app_evt_romantic_missed_you_intro(),
			dialogue: m.app_evt_romantic_missed_you_dialogue()
		},
		stateChanges: { affectionDelta: 20, comfortDelta: 15 },
		cooldownDays: 3,
		oneTime: false,
		priority: 50
	},

	// Deep bond moment (for soulmate)
	{
		id: 'deep_bond_moment',
		name: m.app_evt_deep_bond_moment(),
		type: 'conditional',
		conditions: [
			{ type: 'min_affection', value: 900 },
			{ type: 'min_trust', value: 98 },
			{ type: 'min_intimacy', value: 85 },
			{ type: 'relationship_stage', value: 'committed' },
			{ type: 'days_known', value: 50 }
		],
		scene: {
			id: 'deep_bond_scene',
			intro: m.app_evt_deep_bond_moment_intro(),
			dialogue: m.app_evt_deep_bond_moment_dialogue(),
			choices: [
				{
					text: m.app_evt_deep_bond_moment_choice_1(),
					response: m.app_evt_deep_bond_moment_choice_1_response(),
					stateChanges: { affectionDelta: 200, trustDelta: 30, intimacyDelta: 50, comfortDelta: 40, respectDelta: 30 }
				},
				{
					text: m.app_evt_deep_bond_moment_choice_2(),
					response: m.app_evt_deep_bond_moment_choice_2_response(),
					stateChanges: { affectionDelta: 180, trustDelta: 25, intimacyDelta: 45, comfortDelta: 35 }
				}
			]
		},
		oneTime: true,
		priority: 99
	}
];
