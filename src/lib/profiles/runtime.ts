import { browser } from '$app/environment';
import { isDesktopBuild } from '$lib/services/platform/platform';
export { profileSession, withProfileWrite } from './session';

export const testWindows = browser && import.meta.env.DEV
	? (window as Window & { __utsuwaE2eProfiles?: 'solo' | 'pair' }).__utsuwaE2eProfiles
	: undefined;
export const profilesEnabled = browser && (isDesktopBuild() || !!testWindows);
