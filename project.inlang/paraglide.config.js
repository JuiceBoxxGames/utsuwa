import { defineConfig } from '@inlang/paraglide-js';

// Read by both the Vite plugin and `paraglide-js compile`, so every build and
// `pnpm check` generates the same runtime. The landing page is localized by URL
// (/, /ja, /ru). The app and overlay use the saved choice, then the browser language.
// inlang's generated .gitignore in this folder hides everything except
// settings.json, so this file was added with `git add -f`.
export default defineConfig({
	strategy: ['url', 'baseLocale'],
	// Paraglide sees the browser URL before hooks.ts adds /app on app.*.
	// Include the slash in the optional group so tauri://localhost/app also matches.
	routeStrategies: ['*://app.*:*/*', '/app{/*}?', '/overlay{/*}?'].map((match) => ({
		match,
		strategy: ['localStorage', 'preferredLanguage', 'baseLocale']
	})),
	urlPatterns: [
		{ pattern: '/', localized: [['ja', '/ja'], ['ru', '/ru'], ['en', '/']] },
		{ pattern: '/:path(.*)?', localized: [['en', '/:path(.*)?']] }
	]
});
