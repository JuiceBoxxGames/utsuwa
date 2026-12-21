<script lang="ts">
	import { onMount } from 'svelte';
	import { Tween } from 'svelte/motion';
	import { sineInOut } from 'svelte/easing';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowUpDown from '@lucide/svelte/icons/arrow-up-down';
	import Bookmark from '@lucide/svelte/icons/bookmark';
	import Camera from '@lucide/svelte/icons/camera';
	import Coffee from '@lucide/svelte/icons/coffee';
	import Download from '@lucide/svelte/icons/download';
	import Gamepad2 from '@lucide/svelte/icons/gamepad-2';
	import Hand from '@lucide/svelte/icons/hand';
	import Monitor from '@lucide/svelte/icons/monitor';
	import OrbitIcon from '@lucide/svelte/icons/orbit';
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Smile from '@lucide/svelte/icons/smile';
	import Stars from '@lucide/svelte/icons/stars';
	import Victory from '@lucide/svelte/icons/hand-metal';
	import type { Locale } from '$lib/paraglide/runtime';
	import { sectionUrl } from '$lib/config/links';
	import { GITHUB_RELEASES } from '$lib/config/site';
	import SiteFooter from '$lib/components/marketing/SiteFooter.svelte';
	import { saveData } from '../data-saver';
	import { m } from '$lib/paraglide/messages';
	import { anchor, companions, chapters, chapterAt, moods, shot, turnBetween, type Chapter, type Gesture, type GestureAction, type Mood } from './motion';
	import { enableSwipes } from './swipe';
	import IntroLine from './IntroLine.svelte';
	import MoodSelector from './MoodSelector.svelte';
	import Stage from './Stage.svelte';
	import Orbit from './Orbit.svelte';
	import './tour.css';

	let { showFeatures, expanded, locale }: {
		showFeatures: () => void;
		expanded: boolean;
		locale: Locale;
	} = $props();
	const labels = {
		meet: m.tour_meet, motion: m.tour_motion, expression: m.tour_expression, memory: m.tour_memory,
		photo: m.tour_photo, desktop: m.tour_desktop, download: m.nav_download
	};
	const stops = $derived(chapters.map(name => labels[name]({}, { locale })));
	const gestures = [
		{ id: 'wave', label: m.tour_wave, icon: Hand, reply: m.tour_hello },
		{ id: 'spin', label: m.tour_spin, icon: OrbitIcon, reply: m.tour_again },
		{ id: 'peace', label: m.tour_peace, icon: Victory, reply: m.tour_cheese },
		{ id: 'wink', label: m.tour_wink, icon: Smile, reply: m.tour_secret },
		{ id: 'nod', label: m.tour_nod, icon: ArrowUpDown, reply: m.tour_yes }
	] as const;
	const memories = [
		{ label: m.tour_stars, icon: Stars, prompt: m.tour_stars_prompt, reply: m.tour_stars_reply, note: m.tour_stars_note, print: m.tour_stars_print },
		{ label: m.tour_arcade, icon: Gamepad2, prompt: m.tour_arcade_prompt, reply: m.tour_arcade_reply, note: m.tour_arcade_note, print: m.tour_arcade_print },
		{ label: m.tour_cafe, icon: Coffee, prompt: m.tour_cafe_prompt, reply: m.tour_cafe_reply, note: m.tour_cafe_note, print: m.tour_cafe_print }
	];
	let root: HTMLElement;
	let pages: HTMLElement[] = [];
	let stage: Stage;
	let current = $state(0);
	const camera = new Tween(shot('meet'), { duration: 760, easing: sineInOut });
	let destination: Chapter = 'meet';
	let turns = 0;
	let captionDelay = $state(230);
	let paused = $state(true);
	let visible = $state(false);
	let ready = $state(false);
	let canCapture = $state(false);
	let failed = $state(false);
	let selected = $state(0);
	let choice = $state(0);
	let mood = $state<Mood>('happy');
	let pickedMood = $state(false);
	let action = $state<GestureAction>();
	let burst = $state(0);
	let print = $state('');
	let hidden = $state(false);
	const companion = $derived(companions[selected]);
	const memory = $derived(memories[choice]);
	const chapter = $derived(chapters[current]);
	const gesture = $derived(action?.chapter === chapter ? action.gesture : undefined);
	const still = $derived(paused || expanded || !visible);
	const scene = $derived(camera.current);
	const settled = $derived(scene[chapter] > .999);
	const position = $derived(chapters.reduce((sum, name, i) => sum + scene[name] * i, 0));
	const count = (n: number) => String(n).padStart(2, '0');
	const reply = $derived(gestures.find((it) => it.id === gesture)?.reply);
	const end = $derived(current === stops.length - 1);
	const live = $derived(!(print && chapter === 'photo' && settled));

	function perform(id: Gesture) {
		action = { chapter, gesture: id };
		burst++;
	}
	function moveTo(index: number) {
		if (expanded) return;
		if (!pages[index]) return previewSwipe(0);
		current = index;
		// There is one clock for the transition, including on a fast fling.
		pages[index].scrollIntoView({ block: 'start', behavior: 'instant' });
	}
	function takePhoto() {
		print = stage.capture(memory.print({}, { locale }), choice);
		burst++;
	}
	function previewSwipe(offset: number) {
		if (still) return;
		const toward = chapters[current + Math.sign(offset)];
		if (!toward || !offset) {
			void camera.set({ ...shot(chapter), turns }, { duration: 230 });
		} else {
			void camera.set(shot(chapter, toward, Math.abs(offset) * .23, turns), { duration: 0 });
		}
	}

	function previewShortcut(event: KeyboardEvent) {
		if (expanded || event.defaultPrevented || event.isComposing) return;
		const target = event.target;
		if (!(target instanceof Element)) return;
		if (target.closest('input, textarea, select, [contenteditable], [role="listbox"], [role="combobox"]')) return;
		if (event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && event.code === 'KeyU') {
			if (chapter !== 'desktop' || event.repeat) return;
			event.preventDefault();
			hidden = !hidden;
			return;
		}
		if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
		const screen = target.closest('.tour-screen');
		if (screen && screen.scrollHeight > screen.clientHeight + 1) return;
		const shortcuts: Record<string, number> = {
			ArrowUp: current - 1, ArrowDown: current + 1, PageUp: current - 1, PageDown: current + 1,
			Home: 0, End: chapters.length - 1
		};
		if (!(event.key in shortcuts)) return;
		event.preventDefault();
		moveTo(shortcuts[event.key]);
	}

	// Wait for the rig and the scroll to settle. A visitor's gesture gets the
	// full animation before the next automatic demonstration.
	$effect(() => {
		if (still || !ready || !settled) return;
		if (chapter === 'meet') {
			const hello = setTimeout(() => perform('wave'), 300);
			return () => clearTimeout(hello);
		}
		if (chapter === 'expression' && !pickedMood) {
			const next = moods[(moods.indexOf(mood) + 1) % moods.length];
			const timer = setTimeout(() => mood = next, 3600);
			return () => clearTimeout(timer);
		}
		if (chapter === 'motion') {
			const next = gestures[(gestures.findIndex(item => item.id === gesture) + 1) % gestures.length].id;
			void action;
			const loop = setTimeout(() => perform(next), gesture ? 4650 : 300);
			return () => clearTimeout(loop);
		}
	});

	$effect(() => {
		const night = destination === 'memory' || chapter === 'memory';
		const laptop = destination === 'desktop' || chapter === 'desktop';
		const duration = night ? 1080 : 760;
		// Let the avatar pass through the space the next caption will occupy.
		captionDelay = night ? 685 : laptop ? 465 : 230;
		turns += turnBetween(destination, chapter);
		destination = chapter;
		void camera.set({ ...shot(chapter), turns }, { duration: still ? 0 : duration });
	});
	$effect(() => {
		// Keep the outgoing pose in the blend until it has left the shot.
		if (action && action.chapter !== chapter && scene[action.chapter] === 0) action = undefined;
	});
	$effect(() => {
		if (chapter !== 'desktop') hidden = false;
	});

	onMount(() => {
		pages = Array.from(root.querySelectorAll<HTMLElement>('.tour-scene'));
		const preference = matchMedia('(prefers-reduced-motion: reduce)');
		const applyMotion = () => { paused = preference.matches || saveData(); };
		const visibility = () => { visible = !document.hidden; };
		applyMotion();
		visibility();
		let tops: number[] = [];
		let pageHeight = 0;
		let raf = 0;
		const update = () => {
			raf = 0;
			// Rotation can clamp scrollY before ResizeObserver fires. Compare the
			// new page height first so we never pick a chapter using stale offsets.
			const height = pages[0].getBoundingClientRect().height;
			if (pageHeight !== height) {
				const initial = !pageHeight;
				pageHeight = height;
				tops = pages.map((page) => page.getBoundingClientRect().top + window.scrollY);
				if (!initial) {
					if (Math.abs(window.scrollY - tops[current]) > 1) {
						pages[current].scrollIntoView({ block: 'start', behavior: 'instant' });
					}
					return;
				}
			}
			if (!expanded) current = chapterAt(tops, window.scrollY, current);
		};
		const queue = () => { if (!raf) raf = requestAnimationFrame(update); };
		update();
		const observer = new ResizeObserver(queue);
		observer.observe(pages[0]);
		const stopSwipe = enableSwipes(root, (direction) => moveTo(current + direction), previewSwipe);
		window.addEventListener('scroll', queue, { passive: true });
		document.addEventListener('visibilitychange', visibility);
		preference.addEventListener('change', applyMotion);
		return () => {
			stopSwipe();
			window.removeEventListener('scroll', queue);
			document.removeEventListener('visibilitychange', visibility);
			preference.removeEventListener('change', applyMotion);
			cancelAnimationFrame(raf);
			observer.disconnect();
		};
	});
</script>

<svelte:window onkeydown={previewShortcut} />

<section class="tour" bind:this={root} aria-label={m.tour_label({}, { locale })} data-mood={mood} data-chapter={current}
	data-scene={chapter} style:--caption-delay="{captionDelay}ms" data-night={scene.memory > .47} data-settled={settled} class:still>
	<a class="tour-skip" href="#get-utsuwa">{m.tour_skip({}, { locale })}</a>

	<div class="tour-set" style:--meet={scene.meet} style:--motion={scene.motion}
		style:--expression={scene.expression} style:--memory={scene.memory} style:--photo={scene.photo}
		style:--desktop={scene.desktop} style:--download={scene.download}>
		<Orbit {scene} {mood} {choice} burst={still ? 0 : burst} />
		<div class="platform-shadow" aria-hidden="true"></div>
		<div class="tour-actor" class:concealed={!live}>
			<div class="tour-paper" aria-hidden="true">
				<div class="film" class:arcade={choice === 1} class:cafe={choice === 2}>
					<svg viewBox="0 0 100 100" fill="none">
						<circle cx="48" cy="54" r="41" fill="currentColor" opacity=".25" />
						<ellipse cx="50" cy="46" rx="63" ry="24" transform="rotate(-32 50 46)" stroke="currentColor" stroke-width=".24"/>
						<path d="M12 22q0 6 6 6q-6 0 -6 6q0 -6 -6 -6q6 0 6 -6M84 7q0 7 7 7q-7 0 -7 7q0 -7 -7 -7q7 0 7 -7" fill="currentColor"/>
					</svg>
				</div>
				<span>{memory.print({}, { locale })}</span><span>{companion.name}</span>
			</div>
			<Stage bind:this={stage} {companion} {locale} {mood} {chapter} {scene} active={visible && !expanded && live}
				{paused} {action} hideOverlay={hidden && chapter === 'desktop'} bind:failed bind:ready bind:canCapture />
		</div>
		{#if current === 0}
			{#key companion.id}<div class="tour-chat greeting">{m.tour_greet({ name: companion.name }, { locale })}</div>{/key}
		{:else if current === 1 && reply}
			{#key action}<div class="tour-chat response" role="status">{reply({}, { locale })}</div>{/key}
		{:else if chapter === 'photo' && print && settled}
			<img class="tour-print" src={print} alt={m.tour_print({ name: companion.name }, { locale })} />
			<div class="tour-flash"></div>
		{/if}
	</div>

	{#each chapters as name, i}
		<section class="tour-scene" id={anchor(name)}
			aria-labelledby="chapter-{i}" class:arrived={current === i}>
			<div class="tour-screen" inert={current !== i}>
				{#key locale}
					{#if name === 'meet'}
						<button type="button" class="tour-preview" aria-label={m.tour_preview()} aria-haspopup="dialog" onclick={showFeatures}>
							<span><span class="preview-label">{m.tour_view()}</span> <ArrowRight size={15} /></span>
						</button>
						<a class="tour-release" href={GITHUB_RELEASES + '/tag/v' + import.meta.env.VITE_APP_VERSION}>
							<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
								<path fill="currentColor" d="M8 0C9 6 10 7 16 8C10 9 9 10 8 16C7 10 6 9 0 8C6 7 7 6 8 0Z" />
							</svg>
							{m.hero_eyebrow({ version: import.meta.env.VITE_APP_VERSION })}
						</a>
					{/if}
					<div class="tour-copy">
						{#if name === 'meet'}
							<h1 id="chapter-{i}" class="site-h1">{m.hero_title_full()}</h1>
							<IntroLine />
						{:else if name === 'motion'}
							<h2 id="chapter-{i}" class="site-h2">{m.tour_motion_title()}</h2>
							<p class="site-lede">{m.tour_motion_text()}</p>
							<div class="site-actions">
								{#each gestures as item}
									<button class="btn btn-pill" class:btn-primary={item.id === gesture} class:btn-secondary={item.id !== gesture}
										type="button" aria-pressed={item.id === gesture} onclick={() => perform(item.id)}>
										<item.icon size={17} />{item.label()}
									</button>
								{/each}
							</div>
						{:else if name === 'expression'}
							<h2 id="chapter-{i}" class="site-h2">{m.tour_expression_title()}</h2>
							<p class="site-lede">{m.tour_expression_text({ name: companion.name })}</p>
							<MoodSelector {mood} {companion} choose={(value) => { pickedMood = true; mood = value; burst++; }} />
						{:else if name === 'memory'}
							<h2 id="chapter-{i}" class="site-h2">{m.tour_memory_title()}</h2>
							<p class="site-lede">{m.tour_memory_text()}</p>
							<div class="site-actions">
								{#each memories as item, n}
									<button type="button" class="btn btn-pill" class:btn-primary={choice === n}
										class:btn-secondary={choice !== n} aria-pressed={choice === n}
										onclick={() => { choice = n; print = ''; burst++; }}>
										<item.icon size={17} />{item.label()}
									</button>
								{/each}
							</div>
							{#key choice}
								<div class="tour-dialogue">
									<p>{memory.prompt()}</p>
									<div class="memory-note">
										<Bookmark size={16} />
										<div><strong>{m.tour_note()}</strong>{memory.note()}</div>
									</div>
									<span>{m.tour_later()}</span>
									<div role="status">
										<img src="/landing-page/tour/{companion.id}-face.webp" alt="" width="38" height="38" />
										<p>{memory.reply()}</p>
									</div>
								</div>
							{/key}
						{:else if name === 'photo'}
							<h2 id="chapter-{i}" class="site-h2">{m.tour_photo_title()}</h2>
							<p class="site-lede">{m.tour_photo_text()}</p>
							<div class="site-actions">
								{#if print}
									<a class="btn btn-primary btn-pill" href={print} download="utsuwa-{companion.id}.jpg"><Download size={17} />{m.tour_save()}</a>
									<button class="btn btn-secondary btn-pill" type="button" onclick={() => print = ''}><RotateCcw size={16} />{m.tour_retake()}</button>
								{:else}
									<button type="button" class="btn btn-primary btn-pill" disabled={!settled || !canCapture} onclick={takePhoto}>
										<Camera size={17} />{m.tour_snap()}
									</button>
									<button class="btn btn-secondary btn-pill" type="button" onclick={() => perform(gesture === 'wave' ? 'peace' : 'wave')}>
										<RotateCcw size={16} />{m.tour_pose()}
									</button>
								{/if}
							</div>
						{:else if name === 'desktop'}
							<h2 id="chapter-{i}" class="site-h2">{m.tour_overlay_title()}</h2>
							<p class="site-lede">{m.tour_overlay_text({ name: companion.name })}</p>
							<div class="site-actions">
								<button class="btn btn-primary btn-pill" type="button" aria-keyshortcuts="Control+Shift+U" onclick={() => hidden = !hidden}>
									<Monitor size={16} />{hidden ? m.tour_overlay_on() : m.tour_overlay_off()}
								</button>
								<button class="btn btn-secondary btn-pill" type="button" onclick={showFeatures} aria-haspopup="dialog">
									{m.tour_more()} <ArrowRight size={16} />
								</button>
							</div>
						{:else}
							<h2 id="chapter-{i}" class="site-h2">{m.cta_title()}</h2>
							<p class="site-lede">{m.tour_platforms()}</p>
							<div class="site-actions">
								<a href="/download" class="btn btn-primary btn-pill"><Download size={17} />{m.nav_download()}</a>
								<a href={sectionUrl('app')} class="btn btn-secondary btn-pill">{m.hero_try_browser()} <ArrowRight size={16} /></a>
							</div>
							<SiteFooter compact />
						{/if}
					</div>
				{/key}
			</div>
		</section>
	{/each}

	<nav class="tour-stops" aria-label={m.tour_label({}, { locale })} style:--position={position} style:--steps={chapters.length - 1}>
		<div class="tour-track" aria-hidden="true"><i></i></div>
		{#each stops as label, i}
			<button type="button" aria-label={label} title={label} aria-current={current === i ? 'step' : undefined} onclick={() => moveTo(i)}>
				<span><small>{count(i + 1)} / {count(stops.length)}</small>{label}</span>
			</button>
		{/each}
	</nav>
	{#key locale}
		<div class="tour-remote">
			<div class="tour-picker" role="group" aria-label={m.tour_choose()}>
				{#each companions as item, i}
					<button type="button" aria-label={item.name} title={item.name} aria-pressed={selected === i}
						onclick={() => { selected = i; print = ''; action = undefined; hidden = false; burst++; }}>
						<img src="/landing-page/tour/{item.id}-face.webp" alt="" width="44" height="44" />
					</button>
				{/each}
			</div>
			<button class="tour-next" type="button" onclick={() => moveTo(end ? 0 : current + 1)}
				aria-label={end ? m.tour_back() : current === 0 ? m.tour_explore() : m.tour_next()}>
				{#if end}<ArrowUp size={18} />{:else}<ArrowDown size={18} />{/if}
				<span>{end ? m.tour_back() : current === 0 ? m.tour_explore() : stops[current + 1]}</span>
			</button>
			<button class="tour-pause" type="button" aria-label={paused ? m.tour_play() : m.tour_pause()} onclick={() => paused = !paused}>
				{#if paused}<Play size={16} />{:else}<Pause size={16} />{/if}
			</button>
			{#if failed}<span class="sr-only">{m.tour_still()}</span>{/if}
		</div>
	{/key}
</section>
