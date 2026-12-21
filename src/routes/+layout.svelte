<script lang="ts">
	import '@fontsource-variable/inter';
	import '../app.css';
	import { onMount } from 'svelte';
	import { profilesEnabled } from '$lib/profiles/runtime';
	import { applyColorMode, getColorMode } from '$lib/utils/color-mode';
	import { isLandingPath, isMarketingRoute } from '$lib/utils/marketing-routes';
	import { isTauri } from '$lib/services/platform';
	import { browser } from '$app/environment';
	import { page } from '$app/state';
	import { goto, onNavigate } from '$app/navigation';
	import { modulesStore } from '$lib/stores/modules.svelte';
	import { moduleRegistry } from '$lib/services/modules';
	import { migrateLegacyElevenLabsVoice } from '$lib/services/tts/legacy-voice-migration';
	import { isDesktopBuild } from '$lib/services/platform/platform';
	import { SITE_URL } from '$lib/config/site';
	import { getLocale, localStorageKey } from '$lib/paraglide/runtime';

	let { children } = $props();

	// Marketing/content routes that should never live inside the desktop app.
	const isWebOnly = (path: string) =>
		isLandingPath(path) ||
		path.startsWith('/docs') ||
		path.startsWith('/blog') ||
		path.startsWith('/download');

	// The desktop build must only ever show the app. The window now boots at
	// "/app" (tauri.conf.json), but this also bounces any web-only route to the
	// app as a safety net, using the build-time flag so it can't race.
	const redirecting = $derived(browser && isDesktopBuild() && isWebOnly(page.url.pathname));

	// Every page, marketing included, follows the saved color mode.
	const syncTheme = () => applyColorMode(getColorMode());

	// Marketing pages crossfade into each other. The app never gets this.
	onNavigate((navigation) => {
		const from = navigation.from?.url;
		const to = navigation.to?.url;
		if (!document.startViewTransition || !from || !to) return;
		if (!isMarketingRoute(from.hostname, from.pathname) || !isMarketingRoute(to.hostname, to.pathname)) return;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		return new Promise((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
		});
	});

	if (browser) {
		for (const mod of moduleRegistry) {
			modulesStore.registerModule(mod);
		}
		migrateLegacyElevenLabsVoice();

		// React to system theme changes in real-time when using "system" mode
		window
			.matchMedia('(prefers-color-scheme: dark)')
			.addEventListener('change', syncTheme);

		// In the desktop app, marketing/docs/blog links open in the system
		// browser instead of navigating the webview.
		document.addEventListener('click', (e) => {
			if (!isDesktopBuild()) return;
			const anchor = (e.target as Element).closest('a');
			if (!anchor) return;
			const href = anchor.getAttribute('href');
			if (href && isWebOnly(href)) {
				e.preventDefault();
				e.stopPropagation();
				import('@tauri-apps/plugin-opener').then(({ openUrl }) => {
					openUrl(`${SITE_URL}${href}`);
				});
			}
		}, true);
	}

	onMount(() => {
		const onStorage = (event: StorageEvent) => {
			if (event.key === 'colorMode' || event.key === null) syncTheme();
			// Desktop reloads through the profile coordinator after both windows have saved.
			if (!profilesEnabled && event.key === localStorageKey && !isMarketingRoute(location.hostname, location.pathname)) location.reload();
		};
		window.addEventListener('storage', onStorage);
		let disposed = false;
		let unlisten: (() => void) | undefined;
		if (isTauri()) void import('@tauri-apps/api/window').then(async ({ getCurrentWindow }) => {
			const current = getCurrentWindow();
			if (current.label !== 'main') return;
			const stop = await current.listen('utsuwa-open-character-settings', () => { void goto('/app/settings/persona?view=state'); });
			if (disposed) stop(); else unlisten = stop;
		}).catch(error => console.error('Could not listen for overlay navigation', error));
		return () => { disposed = true; unlisten?.(); window.removeEventListener('storage', onStorage); };
	});

	// The server only sets <html lang> for marketing pages; the app picks its
	// locale on the client. Japanese needs this to get Japanese glyph shapes.
	$effect(() => {
		void page.url.pathname;
		document.documentElement.lang = getLocale();
	});

	// Bounce the desktop app off the landing route into the app itself.
	$effect(() => {
		if (redirecting) goto('/app', { replaceState: true });
	});
</script>

<svelte:head>
	<title>Utsuwa</title>
</svelte:head>

{#if profilesEnabled}
	<!-- Mount the coordinator with the first desktop controls. An early click
	     must never reach a backup or switch before both windows can pause. -->
	{#await import('$lib/profiles/ProfileBoundary.svelte') then boundary}
		<boundary.default />
		{#if !redirecting}{@render children()}{/if}
	{/await}
{:else if !redirecting}
	{@render children()}
{/if}
