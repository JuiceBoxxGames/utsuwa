<script lang="ts">
	import { sectionUrl } from '$lib/config/links';
	import ArrowRightIcon from '@lucide/svelte/icons/arrow-right';
	import ProviderIcons from '$lib/components/icons/ProviderIcons.svelte';
	import HeroVideo from '$lib/components/marketing/HeroVideo.svelte';
	import LandingPillars, { type Pillar } from '$lib/components/marketing/LandingPillars.svelte';
	import VesselLetter from '$lib/components/marketing/VesselLetter.svelte';
	import PostCard from '$lib/components/marketing/PostCard.svelte';
	import FeatureBento from '$lib/components/marketing/FeatureBento.svelte';
	import { m } from '$lib/paraglide/messages';
	import type { Locale } from '$lib/paraglide/runtime';
	import type { BlogPostMeta } from '$lib/utils/blog-posts';

	let { posts, locale }: { posts: BlogPostMeta[]; locale: Locale } = $props();

	// Every provider we actually support today. Keep this honest. The wordmarks
	// are white art, darkened in light mode.
	const WM = '/brand-assets/providers';
	const providers: { name: string; wordmark?: string; glyph?: string; h?: number }[] = [
		{ name: 'OpenAI', wordmark: `${WM}/openai-wordmark-dark.svg`, h: 22 },
		{ name: 'Anthropic', wordmark: `${WM}/anthropic-wordmark-dark.svg`, h: 14 },
		{ name: 'Google Gemini', wordmark: `${WM}/gemini-wordmark-dark.svg`, h: 24 },
		{ name: 'DeepSeek', wordmark: `${WM}/deepseek-wordmark-dark.svg`, h: 22 },
		{ name: 'xAI Grok', wordmark: `${WM}/grok-wordmark-dark.svg`, h: 20 },
		{ name: 'Ollama', glyph: 'ollama' },
		{ name: 'LM Studio', glyph: 'lmstudio' },
		{ name: 'Groq', wordmark: `${WM}/groq-wordmark-dark.svg`, h: 20 },
		{ name: 'ElevenLabs', glyph: 'elevenlabs' },
		{ name: 'Fish Audio', glyph: 'fish-audio' }
	];

	const pillars = (): Pillar[] => [
		{
			id: 'custom',
			label: m.feature_custom_note(),
			note: m.sc_own_avatar(),
			title: m.feature_custom_title(),
			body: m.feature_custom_body(),
			image: '/landing-page/feature-group.webp',
			alt: m.feature_custom_alt(),
			fit: 'cutout'
		},
		{
			id: 'ar',
			label: m.feature_ar_note(),
			note: 'WebXR',
			title: m.feature_ar_title(),
			body: m.feature_ar_body(),
			image: '/landing-page/ar-phone.webp',
			alt: m.feature_ar_alt(),
			fit: 'cutout'
		},
		{
			id: 'ownership',
			label: m.sc_tab_ownership(),
			note: [m.sc_own_model(), m.sc_own_voice(), m.sc_own_avatar()].join(' · '),
			title: m.sc_own_title(),
			body: m.sc_own_sub(),
			image: '/marketing/companion-light.webp',
			imageDark: '/marketing/companion-dark.webp',
			alt: m.sc_own_alt(),
			fit: 'cover'
		}
	];
	// The articles are in English. Only their landing-page previews are translated.
	const previews: Record<string, { title: () => string; description: () => string }> = {
		'dev-log-2026-9-26': { title: m.story_september_title, description: m.story_september_text },
		'moving-to-agpl': { title: m.story_agpl_title, description: m.story_agpl_text },
		'dev-log-2026-7-9': { title: m.story_july_title, description: m.story_july_text }
	};
	function stories() {
		return posts.flatMap(post => {
			const copy = previews[post.slug];
			if (copy) return [{ ...post, title: copy.title(), description: copy.description() }];
			return locale === 'en' ? [post] : [];
		}).slice(0, 3);
	}
	const articles = $derived(stories());
</script>

<section class="device site-container" aria-labelledby="device-title">
	<div class="device-card site-panel">
		<div class="device-copy">
			<p class="site-eyebrow">{m.tour_device_note()}</p>
			<h2 class="site-h2" id="device-title">{m.tour_device_title()}</h2>
			<p class="site-lede">{m.tour_device_text()}</p>
			<a class="btn btn-primary btn-pill" href="/download">{m.nav_download()} <ArrowRightIcon size={16} /></a>
		</div>
		<div class="device-reel"><HeroVideo label={m.hero_video_alt()} /></div>
	</div>
</section>

<section class="models site-container" aria-label={m.models_label()}>
	<p class="site-eyebrow">{m.models_label()}</p>
	<ul class="models-list">
		{#each providers as provider (provider.name)}
			<li>
				{#if provider.wordmark}
					<img class="wordmark" src={provider.wordmark} alt={provider.name} style="height: {provider.h}px" />
				{:else if provider.glyph}
					<ProviderIcons provider={provider.glyph} size={20} themed />
					<span>{provider.name}</span>
				{/if}
			</li>
		{/each}
	</ul>
</section>

<section class="section site-container" aria-labelledby="pillars-title">
	<div class="section-head">
		<p class="site-eyebrow">{m.sc_tabs_label()}</p>
		<h2 id="pillars-title" class="site-h2">{m.sc_label()}</h2>
	</div>
	<LandingPillars pillars={pillars()} label={m.sc_tabs_label()} />
</section>

<FeatureBento />

<div class="section">
	<VesselLetter />
</div>

{#if articles.length}
	<section class="section site-container" aria-labelledby="posts-title">
		<div class="section-head section-head--row">
			<div class="section-head">
				<p class="site-eyebrow">{m.nav_blog()}</p>
				<h2 id="posts-title" class="site-h2">{m.stories_title()}</h2>
			</div>
			<a href="/blog" class="btn btn-secondary btn-pill">{m.stories_all()}</a>
		</div>
		<div class="post-grid">
			{#each articles as post (post.slug)}
				<PostCard {post} {locale} />
			{/each}
		</div>
	</section>
{/if}

<section class="section site-container" aria-labelledby="cta-title">
	<div class="cta site-panel">
		<div class="cta-copy">
			<h2 id="cta-title" class="site-h1">{m.cta_title()}</h2>
			<div class="site-actions">
				<a href="/download" class="btn btn-primary btn-pill">{m.nav_download()}</a>
				<a href={sectionUrl('app')} class="btn btn-secondary btn-pill">
					{m.hero_try_browser()} <ArrowRightIcon size={15} strokeWidth={2.25} />
				</a>
			</div>
		</div>
		<img class="cta-img" src="/landing-page/cta-pair.webp" alt={m.cta_alt()} loading="lazy" />
	</div>
</section>

<style>
	.device-card {
		display: grid;
		grid-template-columns: 43% 57%;
		align-items: center;
	}

	.device-copy {
		display: flex;
		position: relative;
		z-index: 1;
		flex-direction: column;
		align-items: flex-start;
		padding: clamp(28px, 5vw, 68px) 0 clamp(28px, 5vw, 68px) clamp(28px, 5vw, 68px);
		gap: 20px;
	}

	.device-reel {
		position: relative;
		min-width: 0;
		width: 100%;
		height: 100%;
		min-height: 420px;
	}

	@media (max-width: 820px) {
		.device-card { grid-template-columns: minmax(0, 1fr); }
		.device-copy { padding: 28px 24px; gap: 14px; }
		.device-copy .site-lede { font-size: 16px; }
		.device-reel { min-height: 0; height: auto; aspect-ratio: 4 / 3; }
	}

	.models {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 24px;
		padding-top: clamp(48px, 7vw, 88px);
	}

	/* Ten marks as two even rows of five, never a lone orphan */
	.models-list {
		display: grid;
		grid-template-columns: repeat(5, auto);
		justify-content: center;
		justify-items: center;
		align-items: center;
		gap: 28px 56px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.models-list li {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--text-primary);
		font-size: 15px;
		font-weight: 600;
		opacity: 0.75;
	}

	@media (max-width: 900px) {
		.models-list {
			gap: 24px 28px;
		}
	}

	@media (max-width: 640px) {
		.models-list {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 22px 24px;
		}
	}

	.wordmark {
		width: auto;
	}

	:global(html:not(.dark)) .wordmark {
		filter: brightness(0);
	}

	.section {
		padding-top: var(--site-section);
	}

	.section-head {
		display: flex;
		flex-direction: column;
		gap: 14px;
		max-width: 720px;
		margin-bottom: 40px;
	}

	.section-head .section-head {
		margin-bottom: 0;
	}

	.section-head--row {
		flex-direction: row;
		justify-content: space-between;
		align-items: flex-end;
		max-width: none;
	}

	.post-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 24px;
	}

	.cta {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		align-items: end;
		min-height: 460px;
		margin-bottom: var(--site-section);
	}

	.cta-copy {
		display: flex;
		flex-direction: column;
		gap: 28px;
		align-self: center;
		padding: clamp(32px, 6vw, 72px);
	}

	.cta-img {
		justify-self: center;
		width: min(100%, 440px);
		height: auto;
		margin-top: 56px;
	}

	@media (max-width: 900px) {
		.post-grid {
			grid-template-columns: minmax(0, 1fr);
		}

		.section-head--row {
			flex-direction: column;
			align-items: flex-start;
		}

		.cta {
			grid-template-columns: 1fr;
		}

		.cta-img {
			width: min(80%, 360px);
		}
	}
</style>
