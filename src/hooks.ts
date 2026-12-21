import type { Reroute } from '@sveltejs/kit';
import { deLocalizeUrl } from '$lib/paraglide/runtime';

// Subdomain → internal route prefix. On docs.utsuwa.ai a request for
// `/overview/introduction` is routed to `/docs/overview/introduction`, and
// app.utsuwa.ai/settings → /app/settings. This runs on both the server and
// during client-side navigation, so clean subdomain URLs resolve everywhere.
// "Prepend only if missing" keeps already-prefixed paths working as a safety net.
export const reroute: Reroute = ({ url }) => {
	const host = url.hostname;
	// Localized landing URLs resolve to the same route before routing by host.
	// Paraglide throws on an opaque ("null") origin, which tauri:// URLs can
	// have, and the desktop app has no localized pages anyway.
	const pathname = url.origin === 'null' ? url.pathname : deLocalizeUrl(url).pathname;

	// /_app is SvelteKit's own namespace (immutable assets are static, but
	// /_app/env.js is served by the app itself); prefixing it 404s the module
	// and the page never hydrates.
	const passthrough = pathname.startsWith('/api') || pathname.startsWith('/_app');
	if (host.startsWith('docs.')) {
		if (!pathname.startsWith('/docs') && !passthrough) {
			return pathname === '/' ? '/docs' : `/docs${pathname}`;
		}
	} else if (host.startsWith('app.')) {
		if (!pathname.startsWith('/app') && !passthrough) {
			return pathname === '/' ? '/app' : `/app${pathname}`;
		}
	}

	return pathname;
};
