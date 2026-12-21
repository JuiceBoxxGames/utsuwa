<script lang="ts">
	import type { Mood, Shot } from './motion';

	let { scene: s, mood, choice, burst }: { scene: Shot; mood: Mood; choice: number; burst: number } = $props();
	const rotation = $derived(-13 + 62 * s.motion + 30 * s.memory - 15 * s.photo + 41 * s.download);
	const constellations = [
		'M35 72 127 101 89 206 116 222 150 238 207 146 127 101 M150 238 167 333 53 370 89 206',
		'M56 135 96 83 157 98 192 158 218 231 170 246 143 211 100 222 71 275 27 251 56 135',
		'M40 123 180 146 165 237 132 277 68 263 44 216 40 123 M180 146 218 164 213 205 166 229 M95 103 117 73 114 36'
	];
	// Safari can animate six groups without creating a layer for every star.
	const stars = Array.from({ length: 6 }, (_, group) =>
		Array.from({ length: 18 }, (_, point) => {
			const i = group + point * 6;
			const x = (Math.sin(17.09 * i + 17) * 6211 + 7000) % 100;
			const y = (Math.cos(3.12 * i + 11) * 7493 + 8000) % 100;
			return `${x.toFixed(2)}vw ${y.toFixed(2)}dvh 0 ${i % 4 === 0 ? .75 : 0}px`;
		}).join(',')
	);
</script>

{#snippet gleam(x: number, y: number, scale: number)}
	<path d="M0 -1 Q.05 -.05 1 0 Q.05 .05 0 1 Q-.05 .05 -1 0 Q-.05 -.05 0 -1Z"
		transform="translate({x} {y}) scale({scale})" fill="currentColor" />
{/snippet}

{#snippet mark()}
	<g stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none">
		{#if mood === 'happy'}
			<path d="M-25 7Q-30-20-42-35M-4-3Q-6-22-1-54M15 2Q27-21 40-30"/>
		{:else if mood === 'curious'}
			<path d="M-20-32C-21-65 35-65 27-28C24-12 0-14 0 7"/>
			<circle cx="0" cy="23" r="2.5" fill="currentColor" />
		{:else if mood === 'sad'}
			<path d="M0-44C-2-21-29-4-24 13C-17 42 23 34 22 11C21-5 4-15 0-44Z M-12 5Q-17 14-8 18"/>
		{:else if mood === 'playful'}
			<path d="M0 30C-3 25-49-8-36-30Q-22-52 0-29Q20-51 35-31C49-13 20 15 0 30Z"/>
		{:else}
			<path d="M-34-13Q-11-11-13-36M12-35Q10-9 33-12M34 11Q10 10 11 32M-12 32Q-10 10-35 12"/>
		{/if}
	</g>
{/snippet}

<div class="sky" aria-hidden="true">
	<div class="wash"></div>
	<div class="orbit-field">
		<svg class="orbits" viewBox="0 0 1000 1000">
			<defs>
				<pattern id="ink-screen" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(28)">
					<circle cx="2" cy="2" r="1.2" fill="currentColor" />
				</pattern>
			</defs>
			<g opacity={s.meet + s.download}>
				<circle cx="500" cy="560" r="375" fill="var(--bg-primary)" />
				<g opacity=".23" transform="rotate({s.download*70} 500 560)">
					<path fill="url(#ink-screen)" d="M173 386A376 376 0 0 1 817 793A438 438 0 0 0 173 386"/>
					<path fill="url(#ink-screen)" d="M792 342A376 376 0 0 1 171 726A456 456 0 0 0 792 342"/>
				</g>
			</g>
			<g transform="rotate({rotation} 500 540)" opacity={s.meet + s.download}>
				<g fill="none" stroke="currentColor">
					<ellipse cx="500" cy="540" rx="653" ry="230" stroke-width=".9" opacity=".58"/>
					<ellipse cx="500" cy="540" rx="688" ry="252" stroke-dasharray="1 6" opacity=".5"/>
					<ellipse cx="500" cy="540" rx="449" ry="401" opacity=".19"/>
				</g>
				<g class="satellites" transform="translate(500 540) scale(1 .352)">
					<g class="orbit" class:inactive={s.meet + s.download === 0}>
						<ellipse cx="653" cy="0" rx="7" ry="19.9" fill="currentColor"/>
						<ellipse cx="-488" cy="-434" rx="5" ry="14.2" fill="currentColor"/>
						<ellipse cx="528" cy="-384" rx="4" ry="11.4" fill="currentColor"/>
					</g>
				</g>
				{@render gleam(211, 233, 30)}
				{@render gleam(240, 211, 9)}
				{@render gleam(944, 566, 20)}
				{@render gleam(982, 535, 6)}
				{@render gleam(18, 660, 10)}
				{@render gleam(817, 264, 17)}
			</g>
		</svg>
	</div>

	<div class="flow" hidden={!s.motion}>
		<svg viewBox="0 0 800 800">
			<g transform="rotate({(1-s.motion)*132} 400 400)">
				{#each [0,1,2,3,4,5,6,7] as i}
					<path d="M-252 {770-i*21} Q-161 {440-i*24} 410 {416-i*17} T840 {136-i*12}"
						fill="none" stroke="currentColor" stroke-width={i===0 ? 2.4 : 0.9} opacity={.55 - i*.061} />
				{/each}
				<g class="streak">
					<path d="M-252 770 Q-161 440 410 416 T840 136" fill="none" stroke="currentColor" stroke-width="3" pathLength="1" stroke-dasharray=".12 .88" />
				</g>
				{@render gleam(112, 357, 23)}
				{@render gleam(85, 375, 7)}
				{@render gleam(694, 325, 18)}
				{@render gleam(669, 302, 8)}
			</g>
		</svg>
	</div>

	{#if s.expression > 0}
		<svg class="expression" viewBox="0 0 800 800" style:color="var(--mood-{mood})">
			<g transform="rotate({(1 - s.expression) * -48} 400 425)">
				<circle cx="400" cy="425" r="286" fill="currentColor" opacity=".105" />
				<path d="M128 343A284 284 0 0 1 668 525A312 312 0 0 0 128 343" fill="url(#ink-screen)" opacity=".44" />
				<circle cx="400" cy="425" r="305" stroke="currentColor" stroke-width="1.25" stroke-dasharray="3 7" fill="none" opacity=".62" />
			</g>
			{#key mood}
				<g class="marks">
					<g transform="translate(168 232) rotate(-32) scale(.95)">{@render mark()}</g>
					<g transform="translate(622 216) rotate(26) scale(.69)">{@render mark()}</g>
					{@render gleam(131, 385, 24)}
					{@render gleam(116, 359, 8)}
					{@render gleam(686, 362, 22)}
					{@render gleam(710, 340, 9)}
				</g>
			{/key}
		</svg>
	{/if}

	<div class="night">
		{#if s.memory > 0}
			{#each stars as group, i}
				<i class="star" style:box-shadow={group} style:animation-delay="{-i * 1.29}s"></i>
			{/each}
			<i class="meteor"></i><i class="meteor second"></i>
			<svg class="moon" viewBox="0 0 800 800">
				<circle cx="425" cy="418" r="260" fill="currentColor" opacity=".05"/>
				<path d="M533 182A260 260 0 1 0 638 567A244 244 0 1 1 533 182" fill="url(#ink-screen)" opacity=".8" />
				<circle cx="425" cy="418" r="306" fill="none" stroke="currentColor" opacity=".21" />
				{#key choice}
					<path class="constellation" transform="translate(528 24) scale(.71)" d={constellations[choice]} stroke="currentColor" fill="none" pathLength="1"
						stroke-dasharray="1" stroke-width="2" marker-start="url(#point)" marker-mid="url(#point)" marker-end="url(#point)"/>
				{/key}
				<defs>
					<marker id="point" markerWidth="10" markerHeight="10" refX="5" refY="5">
						<circle cx="5" cy="5" r="2.7" fill="currentColor" />
					</marker>
				</defs>
				{@render gleam(186, 198, 34)}
				{@render gleam(158, 163, 11)}
				{@render gleam(685, 371, 16)}
			</svg>
		{/if}
	</div>
	<svg class="shutter" viewBox="0 0 600 600" fill="none">
		<path d="M10 62V10H62M538 10H590V62M590 538V590H538M62 590H10V538" stroke="currentColor" stroke-width="3"/>
		{#each [0,1,2,3,4,5,6,7] as i}
			<path d="M300 -500 720 -500 300 80 120 80Z" transform="rotate({i*45} 300 300)" fill="currentColor" opacity=".037" />
		{/each}
	</svg>
</div>

<svg class="front" viewBox="0 0 1000 1000" aria-hidden="true">
	<g transform="rotate({rotation} 500 540)" opacity={s.meet}>
		<path d="M-153 540A653 230 0 0 0 1153 540" stroke="var(--bg-page)" stroke-width="4" opacity=".5" fill="none" />
		<path d="M-153 540A653 230 0 0 0 1153 540" stroke="currentColor" stroke-width="1.6" fill="none" />
		{@render gleam(278, 751, 28)}
		{@render gleam(312, 781, 10)}
		{@render gleam(815, 743, 18)}
	</g>
	{#if burst}
		{#key burst}
			{#each Array(14) as _, i}
				<g transform="rotate({i*360/14} 500 490)">
					<g class="spark" style:animation-delay="{(i%3)*55}ms">
						{@render gleam(500, 270, i%2 === 0 ? 10 : 18)}
					</g>
				</g>
			{/each}
		{/key}
	{/if}
</svg>

<style>
	.sky, .wash, .night, .flow, .orbit-field { position: absolute; inset: 0; }
	.wash { background: var(--bg-primary); opacity: var(--photo); }
	svg { display: block; position: absolute; overflow: visible; translate: -50% -50%; }
	.orbits, .front { left: var(--actor-x); top: var(--orbit-y); width: var(--orbit-size); }
	.front { z-index: 3; }
	@media (orientation: landscape) {
		.orbit-field { mask-image: linear-gradient(to right, transparent calc(35% * var(--download)), black calc(13% + 45% * var(--download))); }
		.flow { mask-image: linear-gradient(to right, transparent 51%, black 65%); }
	}
	@media (orientation: portrait) {
		.orbit-field { mask-image: linear-gradient(transparent 54px, black 100px); }
	}
	.flow { opacity: var(--motion); }
	.flow svg {
		width: var(--motion-size);
		left: var(--motion-x);
		top: var(--motion-y);
	}
	.expression {
		width: min(var(--expression-size), 117vw);
		left: var(--expression-x);
		top: var(--expression-y);
		opacity: var(--expression);
		transition: color .42s ease;
	}
	@media (orientation: portrait) {
		.expression { top: calc(var(--expression-y) - 5dvh); }
	}
	.marks { transform-origin: 400px 425px; animation: appear .52s var(--ease-brand) both; }
	@keyframes appear { from { opacity: 0; transform: scale(.8) rotate(-6deg); } }
	.night {
		background: var(--night);
		color: var(--night-ink);
		opacity: var(--memory);
	}
	.moon { width: var(--moon-size); left: var(--memory-x); top: var(--memory-y); }
	.star {
		position: absolute;
		width: 1.5px;
		top: 0;
		left: 0;
		aspect-ratio: 1;
		border-radius: 100%;
		animation: twinkle 4s ease-in-out infinite alternate;
	}
	.meteor {
		opacity: 0;
		position: absolute;
		left: 68%;
		top: 6%;
		height: 1px;
		width: 18vw;
		background: currentColor;
		rotate: -32deg;
		animation: shoot 5.2s ease-in infinite;
	}
	.second { left: 37%; top: 56%; animation-delay: -2.65s; }
	.constellation { animation: connect 2s ease both; }
	.shutter {
		top: var(--print-y);
		left: var(--print-x);
		width: calc(var(--print-size) * 1.36);
		opacity: var(--photo);
		rotate: calc(46deg * (1 - var(--photo)));
		mask-image: radial-gradient(circle, black 62%, transparent 100%);
	}
	.spark {
		opacity: 0;
		transform-origin: 500px 270px;
		animation: glint .95s cubic-bezier(.15,.5,.28,1) both;
	}
	.orbit { animation: revolve 42s linear infinite; }
	.orbit ellipse { transform-box: fill-box; transform-origin: center; animation: revolve 42s linear infinite reverse; }
	.orbit.inactive, .orbit.inactive ellipse { animation-play-state: paused; }
	@keyframes revolve { to { transform: rotate(360deg); } }
	.streak { animation: speed 2.8s ease-in-out infinite; }
	@keyframes speed { from { stroke-dashoffset: .12; } to { stroke-dashoffset: -.88; } }
	@keyframes connect { from { stroke-dashoffset: 1; } }
	@keyframes glint {
		0% { transform: scale(.3); opacity: 0; }
		20% { opacity: 1; }
		100% { transform: translateY(-240px) rotate(60deg) scale(.4); opacity: 0; }
	}
	@keyframes twinkle { from { opacity: .13; } to { opacity: .9; } }
	@keyframes shoot {
		0%, 80% { opacity: 0; transform: translateX(100%); }
		88% { opacity: .68; }
		100% { opacity: 0; transform: translateX(-180%); }
	}
	:global(.tour.still) * { animation: none; transition: none; }
</style>
