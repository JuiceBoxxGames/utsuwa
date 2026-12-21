<script lang="ts">
	import { m } from '$lib/paraglide/messages';
	import { moods, type Companion, type Mood } from './motion';

	let { mood, companion, choose }: {
		mood: Mood;
		companion: Companion;
		choose: (value: Mood) => void;
	} = $props();

	const names = {
		happy: m.app_state_mood_happy(), curious: m.app_state_mood_curious(),
		sad: m.app_state_mood_sad(), playful: m.app_state_mood_playful(),
		frustrated: m.app_state_mood_frustrated()
	};
</script>

<div class="moods" role="group" aria-label={m.tour_expression_label()}>
	<div class="faces" style:--portraits="url('/landing-page/tour/{companion.id}-moods.webp')">
		{#each moods as value, i}
			<button type="button" title={names[value]} aria-label={names[value]} aria-pressed={mood === value}
				onclick={() => choose(value)} style:--offset="{i * 100 / (moods.length - 1)}%">
				<span></span>
			</button>
		{/each}
	</div>
	<p><i style:background="var(--mood-{mood})"></i>{names[mood]}</p>
</div>

<style>
	.moods {
		margin-top: .75rem;
		display: grid;
		justify-items: center;
		gap: 14px;
	}
	.faces { display: flex; gap: clamp(4px, .7vw, 12px); }
	button {
		width: clamp(48px, min(5.1vw, 8dvh), 78px);
		aspect-ratio: 1;
		border-radius: 50%;
		display: grid;
		padding: 4px;
		cursor: pointer;
		transition: transform .3s var(--ease-brand);
	}
	span {
		border-radius: inherit;
		background: var(--bg-secondary) var(--portraits) var(--offset) 50% / auto 100% no-repeat;
	}
	/* Let the next stop load the portraits as the visitor leaves the intro. */
	:global(.tour[data-scene="meet"]) .faces span { background-image: none; }
	button[aria-pressed="true"] { box-shadow: inset 0 0 0 2px var(--accent); }
	button:is(:hover, [aria-pressed="true"]) { transform: translateY(-5px); }
	p {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 15px;
		font-weight: 500;
	}
	i { width: 9px; height: 9px; border-radius: 50%; }
	@media (orientation: portrait) {
		.moods { margin-top: .35rem; gap: 6px; }
		button { width: clamp(48px, 14vw, 68px); }
	}
	@media (max-height: 620px) {
		.moods { margin-top: 4px; gap: 2px; }
		button { width: 44px; }
		p { font-size: 13px; }
	}
</style>
