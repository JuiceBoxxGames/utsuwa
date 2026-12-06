<script lang="ts">
	import { onMount } from 'svelte';
	import { getColorMode, setColorMode, type ColorMode } from '$lib/utils/color-mode';

	import SegmentedControl from '$lib/components/ui/SegmentedControl.svelte';
	import Switch from '$lib/components/ui/Switch.svelte';
	import SettingsSection from '$lib/components/settings/SettingsSection.svelte';
	import { Button } from '$lib/components/ui';
	import { wakeLockStore } from '$lib/stores/wake-lock.svelte';
	import { rangeProgress } from '$lib/utils/range-progress';
	import {
		LIPSYNC_INTENSITY_DEFAULT,
		LIPSYNC_INTENSITY_MAX,
		LIPSYNC_INTENSITY_MIN
	} from '$lib/services/lipsync/analyzer';
	import {
		displayStore,
		type ChatDisplayMode,
		type SidebarPosition,
		type ChatBarAlignment,
		type TextRevealSpeed
	} from '$lib/stores/display.svelte';
	import { m } from '$lib/paraglide/messages';

	let colorMode = $state<ColorMode>('system');
	const colorModes: { value: ColorMode; label: string; icon: string }[] = [
		{ value: 'system', label: m.app_set_color_system(), icon: 'monitor' },
		{ value: 'light', label: m.app_set_color_light(), icon: 'sun' },
		{ value: 'dark', label: m.app_set_color_dark(), icon: 'moon' }
	];
	onMount(() => { colorMode = getColorMode(); });

	// Stored values keep their original names; only the labels changed
	const modes: { value: ChatDisplayMode; label: string }[] = [
		{ value: 'bubble', label: m.app_set_layout_immersive() },
		{ value: 'sidebar', label: m.app_set_layout_sidebar() }
	];

	const positions: { value: SidebarPosition; label: string }[] = [
		{ value: 'left', label: m.app_set_pos_left() },
		{ value: 'right', label: m.app_set_pos_right() }
	];

	const alignments: { value: ChatBarAlignment; label: string }[] = [
		{ value: 'left', label: m.app_set_pos_left() },
		{ value: 'center', label: m.app_set_align_center() },
		{ value: 'right', label: m.app_set_pos_right() }
	];

	const revealSpeeds: { value: TextRevealSpeed; label: string }[] = [
		{ value: 'off', label: m.app_set_reveal_off() },
		{ value: 'slow', label: m.app_set_reveal_slow() },
		{ value: 'normal', label: m.app_set_reveal_normal() },
		{ value: 'fast', label: m.app_set_reveal_fast() }
	];

	const sidebarActive = $derived(displayStore.chatDisplayMode === 'sidebar');

	function stepDelay(delta: number) {
		const current = displayStore.typingIndicatorDelayMs / 1000;
		const next = Math.round((current + delta) * 10) / 10;
		displayStore.setTypingIndicatorDelayMs(next * 1000);
	}

	const mouthLabel = $derived(
		displayStore.lipSyncIntensity === LIPSYNC_INTENSITY_DEFAULT
			? m.app_set_default()
			: `${displayStore.lipSyncIntensity.toFixed(2)}x`
	);
</script>

<div class="display-page">
	<header class="page-header"><h2>{m.app_set_nav_display()}</h2><p>{m.app_set_display_desc()}</p></header>
	<SettingsSection title={m.app_set_appearance()}>
		<div class="setting-row">
			<div class="setting-info"><span class="setting-label">{m.app_set_color_theme()}</span><span class="setting-desc">{m.app_set_color_theme_desc()}</span></div>
			<SegmentedControl label={m.app_set_color_theme()} options={colorModes} value={colorMode} onchange={(value) => { colorMode = value; setColorMode(value); }} compact />
		</div>
	</SettingsSection>
	<SettingsSection title={m.app_set_chat_display()}>
		{#snippet actions()}<Button variant="ghost" size="sm" onclick={() => displayStore.resetChatDisplay()}>{m.app_set_reset_to_defaults()}</Button>{/snippet}
		<div class="setting-row">
			<div class="setting-info"><span class="setting-label">{m.app_set_conversation_layout()}</span><span class="setting-desc">{m.app_set_conversation_layout_desc()}</span></div>
			<SegmentedControl label={m.app_set_chat_display_mode()} options={modes} value={displayStore.chatDisplayMode} onchange={displayStore.setChatDisplayMode} compact />
		</div>
		{#if sidebarActive}
			<div class="setting-row">
				<div class="setting-info"><span class="setting-label">{m.app_set_dock_side()}</span><span class="setting-desc">{m.app_set_dock_side_desc()}</span></div>
				<SegmentedControl label={m.app_set_dock_side_label()} options={positions} value={displayStore.sidebarPosition} onchange={displayStore.setSidebarPosition} compact />
			</div>
		{:else}
			<div class="setting-row">
				<div class="setting-info"><span class="setting-label">{m.app_set_input_alignment()}</span><span class="setting-desc">{m.app_set_input_alignment_desc()}</span></div>
				<SegmentedControl label={m.app_set_floating_bar_alignment()} options={alignments} value={displayStore.chatBarAlignment} onchange={displayStore.setChatBarAlignment} compact />
			</div>
		{/if}
		<div class="setting-row">
			<div class="setting-info"><span class="setting-label">{m.app_set_text_reveal()}</span><span class="setting-desc">{m.app_set_text_reveal_desc()}</span></div>
			<SegmentedControl label={m.app_set_text_reveal_speed()} options={revealSpeeds} value={displayStore.textRevealSpeed} onchange={displayStore.setTextRevealSpeed} compact />
		</div>
	</SettingsSection>
	<SettingsSection title={m.app_set_typing_indicator()}>
		<div class="setting-row">
			<div class="setting-info"><span class="setting-label">{m.app_set_wait_tone()}</span><span class="setting-desc">{m.app_set_wait_tone_desc()}</span></div>
			<Switch label={m.app_set_wait_tone()} checked={displayStore.waitToneEnabled} onchange={displayStore.setWaitToneEnabled} />
		</div>
		<div class="setting-row">
			<div class="setting-info"><span class="setting-label">{m.app_set_delay()}</span><span class="setting-desc">{m.app_set_delay_desc()}</span></div>
			<div class="delay-input-container">
				<button class="btn btn-secondary btn-icon" aria-label={m.app_set_decrease_delay()} onclick={() => stepDelay(-0.1)} disabled={displayStore.typingIndicatorDelayMs <= 0}>−</button>
				<input type="number" class="delay-input settings-field" aria-label={m.app_set_delay_seconds()} min="0" max="10" step="0.1" value={(displayStore.typingIndicatorDelayMs / 1000).toFixed(1)} oninput={(e) => { const v = parseFloat(e.currentTarget.value); if (!Number.isNaN(v)) displayStore.setTypingIndicatorDelayMs(v * 1000); }} />
				<span class="delay-unit">s</span>
				<button class="btn btn-secondary btn-icon" aria-label={m.app_set_increase_delay()} onclick={() => stepDelay(0.1)} disabled={displayStore.typingIndicatorDelayMs >= 10000}>+</button>
			</div>
		</div>
	</SettingsSection>
	<SettingsSection title={m.app_set_behavior()}>
		<div class="setting-row">
			<div class="setting-info">
				<span class="setting-label">{m.app_set_keep_awake()}</span>
				<span class="setting-desc">{m.app_set_keep_awake_desc()}</span>
				<span class="setting-desc" role="status">
					{#if wakeLockStore.status === 'unsupported'}{m.app_set_awake_unsupported()}
					{:else if wakeLockStore.status === 'active'}{m.app_set_awake_active()}
					{:else if wakeLockStore.status === 'requesting'}{m.app_set_awake_requesting()}
					{:else if displayStore.keepScreenAwake}{m.app_set_awake_inactive()}
					{:else}{m.app_set_awake_off()}{/if}
				</span>
			</div>
			<Switch label={m.app_set_keep_awake()} checked={displayStore.keepScreenAwake} onchange={displayStore.setKeepScreenAwake} disabled={wakeLockStore.status === 'unsupported' && !displayStore.keepScreenAwake} />
		</div>
		{#if displayStore.keepScreenAwake && wakeLockStore.status === 'inactive'}<Button variant="secondary" size="sm" onclick={() => wakeLockStore.retry()}>{m.app_set_try_again()}</Button>{/if}
		<div class="setting-row">
			<div class="setting-info">
				<span class="setting-label">{m.app_set_mood_expressions()}</span>
				<span class="setting-desc">{m.app_set_mood_expressions_desc()}</span>
			</div>
			<Switch label={m.app_set_mood_expressions()} checked={displayStore.moodExpressions} onchange={displayStore.setMoodExpressions} />
		</div>
		<div class="setting-row">
			<div class="setting-info">
				<label class="setting-label" for="mouth-movement">{m.app_set_mouth_movement()}</label>
				<span class="setting-desc">{m.app_set_mouth_movement_desc()}</span>
			</div>
			<div class="range-control">
				<input
					id="mouth-movement"
					type="range" use:rangeProgress={displayStore.lipSyncIntensity}
					class="settings-range"
					min={LIPSYNC_INTENSITY_MIN}
					max={LIPSYNC_INTENSITY_MAX}
					step="0.05"
					value={displayStore.lipSyncIntensity}
					aria-valuetext={mouthLabel}
					oninput={(e) => displayStore.setLipSyncIntensity(parseFloat(e.currentTarget.value))}
				/>
				<span class="range-value" aria-hidden="true">{mouthLabel}</span>
			</div>
		</div>
		<div class="setting-row">
			<div class="setting-info">
				<span class="setting-label">{m.app_set_personalized_moments()}</span>
				<span class="setting-desc">{m.app_set_personalized_moments_desc()}</span>
			</div>
			<Switch label={m.app_set_personalized_moments()} checked={displayStore.generatedMoments} onchange={displayStore.setGeneratedMoments} />
		</div>
	</SettingsSection>
</div>

<style>
	.delay-input-container {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}

	.delay-input {
		width: 3.5rem;
		padding: 0.35rem 0.5rem;

		text-align: center;
		appearance: textfield;
		-moz-appearance: textfield;
	}

	.delay-input::-webkit-outer-spin-button,
	.delay-input::-webkit-inner-spin-button {
		-webkit-appearance: none;
	}

	.range-control {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		width: 240px;
		max-width: 100%;
	}

	@media (max-width: 640px) {
		.range-control { width: 100%; }
	}

	.range-value {
		min-width: 3.5rem;
		font-size: 0.8rem;
		font-variant-numeric: tabular-nums;
		text-align: right;
		color: var(--text-secondary);
	}

	.delay-unit {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}
</style>
