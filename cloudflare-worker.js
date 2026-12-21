// Cloudflare deploy entry: API rate limit (src/lib/config/api-rate-limit.ts),
// subdomain routing (src/lib/config/host-routing.ts), then SvelteKit's worker.
// Build with WORKERS_CI=1 so the Cloudflare adapter runs.
import { apiRateLimited } from './src/lib/config/api-rate-limit.ts';
import { routeByHost } from './src/lib/config/host-routing.ts';

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url);
		const rewrite = routeByHost(url);
		// Only "/" needs host routing before static assets. Serve the prerendered
		// homepage without starting Kit or querying the Worker cache.
		if (!rewrite && url.pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')) {
			return env.ASSETS.fetch(request);
		}
		const limited = await apiRateLimited(request, env.API_RATE_LIMIT);
		if (limited) return limited;
		const { default: kit } = await import('./.svelte-kit/cloudflare/_worker.js');
		return kit.fetch(rewrite ? new Request(rewrite, request) : request, env, ctx);
	}
};
