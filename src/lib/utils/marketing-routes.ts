import type { Locale } from '$lib/paraglide/runtime';

export const landingLocales = {
	en: { path: '/', label: 'English', og: 'en_US' },
	ja: { path: '/ja', label: '日本語', og: 'ja_JP' },
	ru: { path: '/ru', label: 'Русский', og: 'ru_RU' }
} satisfies Record<Locale, { path: string; label: string; og: string }>;

export function isLandingPath(pathname: string) {
	return Object.values(landingLocales).some(({ path }) => path === pathname);
}

const MARKETING = ['/blog', '/download', '/privacy', '/terms'];

export function isMarketingRoute(hostname: string, pathname: string): boolean {
	// docs.* and app.* reroute "/" to their own section
	if (/^(docs|app)\./.test(hostname)) return false;
	if (isLandingPath(pathname)) return true;
	return MARKETING.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
