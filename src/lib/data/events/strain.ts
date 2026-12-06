import type { EventDefinition } from '$lib/types/events';
import { m } from '../../paraglide/messages.js';

// Fired by the turn pipeline when the stage engine demotes a stage (stats fell
// below the hysteresis band, usually after a long absence). Not part of
// allEvents: it has no trigger conditions of its own, so the general event
// check would fire it every turn. The cooldown still applies through the
// normal completion records.
export const relationshipStrainEvent: EventDefinition = {
	id: 'relationship_strain',
	name: m.app_evt_relationship_strain(),
	type: 'conditional',
	conditions: [],
	scene: {
		id: 'relationship_strain_scene',
		intro: m.app_evt_relationship_strain_intro(),
		dialogue: m.app_evt_relationship_strain_dialogue(),
		choices: [
			{
				text: m.app_evt_relationship_strain_choice_1(),
				response: m.app_evt_relationship_strain_choice_1_response(),
				stateChanges: { comfortDelta: 5, trustDelta: 2 }
			},
			{
				text: m.app_evt_relationship_strain_choice_2(),
				response: m.app_evt_relationship_strain_choice_2_response(),
				stateChanges: { comfortDelta: -3 }
			}
		]
	},
	oneTime: false,
	cooldownDays: 1,
	priority: 90
};
