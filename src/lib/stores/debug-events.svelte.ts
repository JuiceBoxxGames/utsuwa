import type { EventDefinition } from '$lib/types/events';
import { m } from '../paraglide/messages.js';

// Developer-tools events. The developer page triggers one and navigates home;
// it opens right away if a page is listening, otherwise when the next one mounts.
let pendingEvent: EventDefinition | null = null;
let listener: ((event: EventDefinition) => void) | null = null;

export const debugEventsStore = {
	trigger(event: EventDefinition) {
		if (listener) listener(event);
		else pendingEvent = event;
	},

	listen(fn: (event: EventDefinition) => void): () => void {
		listener = fn;
		const event = pendingEvent;
		pendingEvent = null;
		if (event) fn(event);
		return () => {
			if (listener === fn) listener = null;
		};
	}
};

// Sample test events for debugging
export const testEvents: EventDefinition[] = [
	{
		id: 'test_milestone',
		name: m.app_dev_test_event_milestone(),
		type: 'milestone',
		conditions: [],
		scene: {
			id: 'test_milestone_scene',
			intro: m.app_dev_test_milestone_intro(),
			dialogue: m.app_dev_test_milestone_dialogue()
		},
		stateChanges: { affectionDelta: 5 },
		oneTime: false,
		priority: 100
	},
	{
		id: 'test_anniversary',
		name: m.app_dev_test_event_anniversary(),
		type: 'anniversary',
		conditions: [],
		scene: {
			id: 'test_anniversary_scene',
			intro: m.app_dev_test_anniversary_intro(),
			dialogue: m.app_dev_test_anniversary_dialogue()
		},
		stateChanges: { affectionDelta: 10, trustDelta: 5 },
		oneTime: false,
		priority: 80
	},
	{
		id: 'test_conditional',
		name: m.app_dev_test_event_conditional(),
		type: 'conditional',
		conditions: [],
		scene: {
			id: 'test_conditional_scene',
			intro: m.app_dev_test_conditional_intro(),
			dialogue: m.app_dev_test_conditional_dialogue(),
			choices: [
				{
					text: m.app_dev_test_choice_listening(),
					response: m.app_dev_test_choice_listening_resp(),
					stateChanges: { trustDelta: 10 }
				},
				{
					text: m.app_dev_test_choice_what(),
					response: m.app_dev_test_choice_what_resp(),
					stateChanges: { affectionDelta: 5 }
				}
			]
		},
		oneTime: false,
		priority: 70
	},
	{
		id: 'test_random',
		name: m.app_dev_test_event_random(),
		type: 'random',
		conditions: [],
		scene: {
			id: 'test_random_scene',
			dialogue: m.app_dev_test_random_dialogue()
		},
		stateChanges: { comfortDelta: 3 },
		oneTime: false,
		priority: 30
	}
];
