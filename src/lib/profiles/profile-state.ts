import { PROFILE_STATE_PREFIX } from '../db/storage-inventory';
import { isProfileId, ORIGINAL } from './catalog';

// A crash can leave a perfectly readable character row before the last file,
// permissions and reminder state have been verified. Keep the completion
// record outside the directory so a rebuild can still tell the difference.
type State = 'stage' | 'ready' | 'write' | 'erase';
const buildLock = PROFILE_STATE_PREFIX + 'create';

export function profileState(id: string) {
	if (!isProfileId(id)) throw new Error('Invalid companion ID');
	return localStorage.getItem(PROFILE_STATE_PREFIX + id);
}

export function setProfileState(id: string, state: State | null) {
	if (!isProfileId(id)) throw new Error('Invalid companion ID');
	const key = PROFILE_STATE_PREFIX + id;
	if (localStorage.getItem(key) === state) return;
	if (state === null) localStorage.removeItem(key);
	else localStorage.setItem(key, state);
	if (localStorage.getItem(key) !== state) throw new Error('Could not record profile state');
}

export function recordedIds() {
	return Object.keys(localStorage).filter(key => key.startsWith(PROFILE_STATE_PREFIX))
		.map(key => key.slice(PROFILE_STATE_PREFIX.length)).filter(isProfileId);
}

export function stagedIds() {
	return recordedIds().filter(id => id !== ORIGINAL && profileState(id) === 'stage');
}

// A newly opening window must not mistake an active restore for a crash.
export async function withCreationLock<T>(work: () => Promise<T>): Promise<T> {
	if (!navigator.locks) return work();
	return await navigator.locks.request(buildLock, work);
}
