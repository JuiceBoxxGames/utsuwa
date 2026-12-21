<script lang="ts">
	import { m } from '$lib/paraglide/messages';
	import { anchor } from './motion';

	// Keep word order and punctuation in the translation. The message slots
	// are chapter links, so no catalog needs to contain HTML.
	const links = [
		{ chapter: 'motion', label: m.hero_move() },
		{ chapter: 'expression', label: m.hero_feel() },
		{ chapter: 'memory', label: m.hero_remember() }
	] as const;
	const parts = m.hero_lede({ move: '|motion|', feel: '|expression|', remember: '|memory|' }).split('|');
</script>

<p class="site-lede">
	{#each parts as part}{@const link = links.find(item => item.chapter === part)}{#if link}<a href="#{anchor(link.chapter)}">{link.label}</a>{:else}{part}{/if}{/each}
</p>

<style>
	a {
		color: var(--text-primary);
		font-weight: 500;
		text-decoration: underline;
		text-decoration-thickness: .055em;
		text-decoration-color: var(--bg-tertiary);
		text-underline-offset: .16em;
		transition: text-decoration-color .2s;
	}
	a:lang(ja) { white-space: nowrap; }
	a:hover, a:focus-visible { text-decoration-color: currentColor; }
</style>
