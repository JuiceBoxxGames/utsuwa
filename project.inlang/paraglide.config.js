import { defineConfig } from '@inlang/paraglide-js';

// Read by both the Vite plugin and `paraglide-js compile`, so every build and
// `pnpm check` generates the same runtime. The landing page is localized by URL
// (/ja); the app and desktop overlay have no locale prefixes and resolves from the saved choice,
// then the browser language, then English.
// inlang's generated .gitignore in this folder hides everything except
// settings.json, so this file was added with `git add -f`.
export default defineConfig({
	strategy: ['url', 'baseLocale'],
	routeStrategies: [
		{ match: '/app/:path(.*)?', strategy: ['localStorage', 'preferredLanguage', 'baseLocale'] },
		{ match: '/overlay/:path(.*)?', strategy: ['localStorage', 'preferredLanguage', 'baseLocale'] }
	],
	urlPatterns: [
		{ pattern: '/', localized: [['ja', '/ja'], ['en', '/']] },
		{ pattern: '/:path(.*)?', localized: [['en', '/:path(.*)?']] }
	]
});
