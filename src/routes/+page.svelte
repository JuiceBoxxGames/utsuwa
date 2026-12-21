<script lang="ts">
	import '$lib/styles/marketing.css';
	import type { PageData } from './$types';
	import { SITE_URL } from '$lib/config/site';
	import SiteNav from '$lib/components/marketing/SiteNav.svelte';
	import XIcon from '@lucide/svelte/icons/x';
	import Tour from '$lib/components/marketing/tour/Tour.svelte';
	import { m } from '$lib/paraglide/messages';
	import { getLocale, getLocaleForUrl, locales, type Locale } from '$lib/paraglide/runtime';
	import { browser } from '$app/environment';
	import { page } from '$app/state';
	import { landingLocales } from '$lib/utils/marketing-routes';

	let { data }: { data: PageData } = $props();

	// The locale middleware has already stripped the path prefix on the server.
	const locale = $derived(browser ? getLocaleForUrl(page.url) : getLocale());
	const landingUrl = (lang: Locale) => lang === 'en' ? SITE_URL : SITE_URL + landingLocales[lang].path;
	const canonical = $derived(landingUrl(locale));
	const ogImage = $derived(SITE_URL + '/brand-assets/' + (locale === 'ja' ? 'og-ink-ja' : 'og-ink') + '.jpg');
	const title = $derived(m.home_meta_title({}, { locale }));
	const description = $derived(m.home_meta_description({}, { locale }));
	const summary = $derived(m.home_meta_description_short({}, { locale }));
	let details = $state<HTMLDialogElement>();
	const loadDetails = () => import('$lib/components/marketing/FeatureDetails.svelte');
	let content = $state.raw<ReturnType<typeof loadDetails>>();
	const expanded = $derived(!!content);

	function showFeatures() {
		if (!details) return;
		content = loadDetails();
		details.showModal();
		details.scrollTop = 0;
	}
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<link rel="canonical" href={canonical} />
	{#each locales as lang}
		<link rel="alternate" hreflang={lang} href={landingUrl(lang)} />
	{/each}
	<link rel="alternate" hreflang="x-default" href={SITE_URL} />
	<link rel="preload" as="image" href="/landing-page/tour/tsuki.webp" type="image/webp" />

	<!-- Open Graph -->
	<meta property="og:type" content="website" />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:image" content={ogImage} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:url" content={canonical} />
	<meta property="og:site_name" content="Utsuwa" />
	<meta property="og:locale" content={landingLocales[locale].og} />

	<!-- Twitter Card -->
	<meta name="twitter:card" content="summary_large_image" />
	<meta name="twitter:title" content={title} />
	<meta name="twitter:description" content={summary} />
	<meta name="twitter:image" content={ogImage} />

	<!-- Structured Data -->
	{@html `<script type="application/ld+json">${JSON.stringify({
		'@context': 'https://schema.org',
		'@type': 'SoftwareApplication',
		name: 'Utsuwa',
		description: summary,
		inLanguage: locale,
		url: canonical,
		applicationCategory: 'DesktopApplication',
		operatingSystem: 'macOS, Windows, Linux, Web',
		offers: {
			'@type': 'Offer',
			price: '0',
			priceCurrency: 'USD'
		},
		license: 'https://www.gnu.org/licenses/agpl-3.0.html',
		author: {
			'@type': 'Organization',
			name: 'Juice Boxx Games LLC',
			url: SITE_URL
		}
	})}</script>`}
</svelte:head>

<div class="docs-site site-shell tour-home">
	<SiteNav onFeatures={showFeatures} {locale} />

	<main>
		<Tour {showFeatures} {expanded} {locale} />
	</main>

	<dialog bind:this={details} aria-label={m.nav_features({}, { locale })} onclose={() => content = undefined}>
		{#key locale}
			<div class="feature-bar">
				<h2>{m.nav_features()}</h2>
				<button type="button" class="btn btn-secondary btn-icon" aria-label={m.tour_close()} onclick={() => details?.close()}>
					<XIcon size={19} />
				</button>
			</div>
			{#if content}
				{#await content}
					<p class="site-container" role="status">{m.app_set_dev_loading()}</p>
				{:then detailsPage}
					<detailsPage.default posts={data.posts} {locale} />
				{:catch}
					<div class="site-container">
						<button class="btn btn-secondary" type="button" onclick={showFeatures}>{m.app_set_try_again()}</button>
					</div>
				{/await}
			{/if}
		{/key}
	</dialog>
</div>

<style>
	:global(html:has(.tour-home dialog[open])) { overflow: hidden; }
	dialog {
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		background: var(--bg-page);
		color: var(--text-primary);
		overscroll-behavior: contain;
	}
	.feature-bar {
		position: sticky;
		top: 0;
		background: var(--bg-page);
		z-index: 5;
		max-width: var(--site-max);
		margin-inline: auto;
		padding: 12px var(--site-gutter);
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.feature-bar h2 { font-size: 22px; font-weight: 500; }
	.feature-bar .btn { width: 44px; height: 44px; border-radius: 50%; }
</style>
