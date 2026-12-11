// Import the paraglide barrel by explicit file path (not the directory):
// this module is also unit-tested under bare Node, which cannot resolve a
// directory import. `messages.js` re-exports every message as `m`.
import { m } from '../../paraglide/messages.js';

/** What the companion is actually doing while a turn is in flight. */
export type ThinkingPhase = 'remembering' | 'seeing' | 'thinking';

export function phaseLabel(phase: ThinkingPhase): string {
	// Resolve the message at call time so a locale change is picked up
	// without re-importing the module.
	switch (phase) {
		case 'remembering':
			return m.app_chat_phase_remembering();
		case 'seeing':
			return m.app_chat_phase_looking();
		case 'thinking':
			return m.app_chat_phase_thinking();
	}
}
