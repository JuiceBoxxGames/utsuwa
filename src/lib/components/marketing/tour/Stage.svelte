<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '$lib/paraglide/messages';
	import type { createAvatar, Frame } from './avatar';
	import type { Locale } from '$lib/paraglide/runtime';
	import type { Companion, GestureAction, Mood, Shot, Chapter } from './motion';
	import { postcard } from './postcard';

	let { companion, scene, chapter, locale, mood, active, paused, action, hideOverlay, failed = $bindable(false), ready = $bindable(false), canCapture = $bindable(false) }: {
		companion: Companion;
		locale: Locale;
		mood: Mood;
		scene: Shot;
		chapter: Chapter;
		active: boolean;
		paused: boolean;
		hideOverlay: boolean;
		action?: GestureAction;
		failed: boolean;
		ready: boolean;
		canCapture: boolean;
	} = $props();

	let canvas: HTMLCanvasElement;
	let poster: HTMLImageElement;
	let size = $state(0);
	let avatar = $state.raw<ReturnType<typeof createAvatar>>();
	let loaded = $state<string>();
	const gesture = $derived(action?.chapter === chapter ? action.gesture : undefined);
	const still = $derived.by(() => {
		if (hideOverlay) return 'desktop-empty';
		const suffixes = {
			meet: '', motion: '-' + (gesture ?? 'wave'), expression: '-' + mood,
			memory: '-memory', photo: gesture === 'wave' ? '-bye' : '-photo',
			desktop: '-desktop', download: '-bye'
		};
		return companion.id + suffixes[chapter];
	});
	let posterLoaded = $state<string>();
	let mounted = $state(false);
	let time = 0.25;
	let actionStart = -10;
	let pointer = { x: 0, y: 0 };
	let cursor = { x: 0, y: 0 };
	let last: Frame;

	onMount(() => {
		mounted = true;
		// Change the drawing buffer on viewport resize, never mid-swipe.
		const resize = () => { size = Math.min(innerHeight * 1.12, innerWidth * 1.45); };
		resize();
		const lost = () => { failed = true; };
		const move = (event: PointerEvent) => {
			if (event.pointerType !== 'mouse') return;
			cursor.x = 2 * event.clientX / innerWidth - 1;
			cursor.y = 2 * event.clientY / innerHeight - 1;
		};
		const reset = () => { cursor = { x: 0, y: 0 }; };
		canvas.addEventListener('webglcontextlost', lost);
		window.addEventListener('resize', resize);
		window.addEventListener('pointermove', move, { passive: true });
		document.documentElement.addEventListener('pointerleave', reset);
		return () => {
			mounted = false;
			canvas.removeEventListener('webglcontextlost', lost);
			window.removeEventListener('resize', resize);
			window.removeEventListener('pointermove', move);
			document.documentElement.removeEventListener('pointerleave', reset);
			avatar?.dispose();
		};
	});

	function webGLAvailable() {
		try {
			return window.WebGL2RenderingContext && window.DecompressionStream &&
				canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
		} catch {
			return false;
		}
	}

	$effect(() => {
		if (!mounted || !active || paused || avatar || failed) return;
		if (!webGLAvailable()) {
			failed = true;
			return;
		}
		let cancelled = false;
		void import('./avatar').then(({ createAvatar }) => {
			if (!cancelled) avatar = createAvatar(canvas);
		}).catch(() => { if (!cancelled) failed = true; });
		return () => { cancelled = true; };
	});

	$effect(() => {
		const actor = avatar;
		if (!actor || failed) return;
		const selected = companion;
		const request = new AbortController();
		loaded = undefined;
		void actor.load(selected, request.signal).then(() => {
			if (request.signal.aborted) return;
			// Paint before hiding the poster, even if the next display frame is late.
			last = { scene, time, mood, action, hideOverlay, x: 0, y: 0, elapsed: paused ? 1.1 : time - actionStart };
			actor.render(last, 0);
			loaded = selected.id;
		}).catch(() => { if (!request.signal.aborted) failed = true; });
		return () => request.abort();
	});

	$effect(() => {
		if (action) actionStart = time;
	});

	$effect(() => {
		ready = loaded === companion.id && !failed;
	});
	$effect(() => {
		canCapture = ready || posterLoaded === still;
	});

	$effect(() => {
		if (size) avatar?.resize(size);
	});

	const preparing = $derived(scene.desktop > 0 ? 'desktop' : chapter);
	$effect(() => {
		const actor = avatar;
		if (!active || !actor || !loaded || failed) return;
		void actor.prepare(preparing)?.then(() => {
			// Paused tours have no animation loop to pick up a late texture.
			if (mounted && active && paused && loaded && !failed) actor.render(last, 0);
		});
	});

	$effect(() => {
		const actor = avatar;
		if (!active || !actor || !loaded || failed) return;
		if (paused) {
			// Resize and chapter changes still need a single static frame.
			void size;
			last = { scene, time, mood, action, hideOverlay, x: 0, y: 0, elapsed: 1.1 };
			actor.render(last, 0);
			return;
		}
		let id = 0;
		let previous = 0;
		function tick(now: number) {
			id = requestAnimationFrame(tick);
			// Full speed for gestures and camera moves, half rate for breathing.
			const moving = scene[chapter] < 1 || time - actionStart < 2.85;
			if (previous && now - previous < 1000 / (moving ? 60 : 30) - 1) return;
			const dt = previous ? Math.min(0.05, (now - previous) / 1000) : 0;
			previous = now;
			time += dt;
			pointer.x += (cursor.x - pointer.x) * dt * 5;
			pointer.y += (cursor.y - pointer.y) * dt * 5;
			last = {
				time, x: pointer.x, y: pointer.y, mood, scene, hideOverlay,
				action, elapsed: time - actionStart
			};
			actor!.render(last, dt);
		}
		id = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(id);
	});

	export function capture(caption: string, choice: number) {
		const live = avatar && loaded === companion.id && last && !failed;
		if (live) avatar!.render(last, 0);
		return postcard(live ? canvas : poster, companion.name, caption, choice);
	}
</script>

<div class="portrait" class:live={ready}>
	<img bind:this={poster} src="/landing-page/tour/{ready ? companion.id : still}.webp"
		onload={() => posterLoaded = ready ? companion.id : still}
		width="1280" height="1280" fetchpriority="high" alt={hideOverlay ? '' : m.tour_avatar({ name: companion.name }, { locale })} />
	<canvas bind:this={canvas} aria-hidden="true"></canvas>
</div>

<style>
	.portrait { position: absolute; inset: 0; pointer-events: none; }
	img, canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
	canvas, .live img { opacity: 0; }
	.live canvas { opacity: 1; }
</style>
