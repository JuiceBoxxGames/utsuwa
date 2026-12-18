import { profilesEnabled, profileSession } from './runtime';

// A failed synchronous settings write leaves the edited value in memory.
// Retain it for retry before a switch can replace the current document.
const pending = new Map<string, { value: string | null; before: string | null }>();
let failed = $state(false);

function write(key: string, value: string | null) {
	if (value === null) localStorage.removeItem(key);
	else localStorage.setItem(key, value);
}

export function saveSetting(key: string, value: string | null, strict = false) {
	if (!profilesEnabled) return write(key, value);
	// Store initialization and provider discovery can finish after a reset
	// has started. Never write stale preferences back over the cleared ones.
	if (profileSession.paused) {
		if (strict) throw new Error('Companion is switching');
		return;
	}
	const before = localStorage.getItem(key);
	try {
		write(key, value);
		pending.delete(key);
	} catch (error) {
		// A file selection must roll back along with its staged file.
		if (strict) throw error;
		pending.set(key, { value, before });
	}
	failed = pending.size > 0;
}

function retry() {
	for (const [key, { value, before }] of pending) {
		const current = localStorage.getItem(key);
		if (current !== value) {
			// A retry must never overwrite a newer edit from the other window.
			if (current !== before) throw new Error('Settings changed in another window');
			write(key, value);
		}
		pending.delete(key);
	}
	failed = pending.size > 0;
}

export const pendingSettings = {
	get failed() { return failed; },
	retry
};
