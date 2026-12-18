export { profileSession, withProfileWrite } from './session.ts';

// This module must be safe before Kit starts. The storage inventory itself
// depends on it and must not import stores or open the original database.
const browser = typeof window !== 'undefined';
export const testWindows = browser && import.meta.env?.DEV
	? (window as Window & { __utsuwaE2eProfiles?: 'solo' | 'pair' }).__utsuwaE2eProfiles
	: undefined;
const desktop = typeof __IS_DESKTOP__ !== 'undefined' && __IS_DESKTOP__;
export const profilesEnabled = browser && (desktop || !!testWindows);
