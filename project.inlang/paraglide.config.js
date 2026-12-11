import { defineConfig } from '@inlang/paraglide-js';

// Read by both the Vite plugin and `paraglide-js compile`, so every build and
// `pnpm check` generates the same runtime. The landing page is localized by URL
// (/, /ja); every other path (including the app at /app) resolves the locale
// from localStorage / preferred language / baseLocale, so the in-app language
// picker persists across reloads.
// inlang's generated .gitignore in this folder hides everything except
// settings.json, so this file was added with `git add -f`.
export default defineConfig({
	// localStorage first so the in-app picker wins on the client; `url` still
	// resolves the /ja landing on the server (no localStorage there).
	strategy: ['localStorage', 'url', 'preferredLanguage', 'baseLocale'],
	urlPatterns: [
		{ pattern: '/', localized: [['ja', '/ja'], ['en', '/']] },
		{ pattern: '/:path(.*)?', localized: [['en', '/:path(.*)?']] }
	]
});
