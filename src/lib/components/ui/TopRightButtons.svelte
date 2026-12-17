<script lang="ts">
	import { profilesEnabled } from '$lib/profiles/runtime';
	import { goto } from '$app/navigation';
	import { m } from '$lib/paraglide/messages';
	import { Icon } from '$lib/components/ui';
	import CameraSettingsPanel from '$lib/components/ui/CameraSettingsPanel.svelte';
	import ArUnsupportedModal from '$lib/components/ui/ArUnsupportedModal.svelte';
	import { localPath } from '$lib/config/links';
	import { isTauri } from '$lib/services/platform';
	import { arStore } from '$lib/stores/ar.svelte';
	import { getColorMode, cycleColorMode, type ColorMode } from '$lib/utils/color-mode';
	import { onMount } from 'svelte';
	import type { Reminder } from '$lib/types/memory';

	interface Props {
		onInfoClick: () => void;
		upcomingReminders?: Reminder[];
		onDeleteReminder?: (id: number) => void;
		recentFired?: Reminder[];
		onDismissRecentFired?: (id: number) => void;
	}

	let {
		onInfoClick,
		upcomingReminders = [],
		onDeleteReminder,
		recentFired = [],
		onDismissRecentFired
	}: Props = $props();
	let showOverlayBtn = $state(false);
	let clusterOpen = $state(false);
	let remindersOpen = $state(false);
	let showCamera = $state(false);
	let colorMode = $state<ColorMode>('system');
	let rootEl = $state<HTMLDivElement | null>(null);
	let showArModal = $state(false);

	function handleArClick() {
		if (!arStore.supported) {
			rootEl?.querySelector<HTMLButtonElement>('.cluster-trigger')?.focus();
			showArModal = true;
			clusterOpen = false;
			return;
		}
		if (arStore.active) {
			arStore.exit();
		} else {
			arStore.enter();
		}
	}

	const themeIcon = $derived(
		colorMode === 'system' ? 'monitor' : colorMode === 'light' ? 'sun' : 'moon'
	);
	const themeLabel = $derived(
		m.theme_label({
			mode:
				colorMode === 'system'
					? m.theme_system()
					: colorMode === 'light'
						? m.theme_light()
						: m.theme_dark()
		})
	);

	onMount(() => {
		showOverlayBtn = isTauri();
		colorMode = getColorMode();

		// Close dropdowns when clicking anywhere outside the root element
		const onPointerDown = (e: PointerEvent) => {
			if (!rootEl || rootEl.contains(e.target as Node)) return;
			clusterOpen = false;
			remindersOpen = false;
			showCamera = false;
		};
		const onKeydown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
			if (event.target instanceof Element && event.target.closest('[role="dialog"]:not(.camera-panel)')) return;
			let target: string;
			if (showCamera) { showCamera = false; target = `[aria-label="${m.app_overlay_camera_settings()}"]`; }
			else if (remindersOpen) { remindersOpen = false; target = '.reminder-trigger'; }
			else if (clusterOpen) { clusterOpen = false; target = '.cluster-trigger'; }
			else return;
			event.preventDefault();
			rootEl?.querySelector<HTMLButtonElement>(target)?.focus();
		};
		document.addEventListener('pointerdown', onPointerDown);
		document.addEventListener('keydown', onKeydown);
		return () => {
			document.removeEventListener('pointerdown', onPointerDown);
			document.removeEventListener('keydown', onKeydown);
		};
	});

	function toggleCluster() {
		clusterOpen = !clusterOpen;
		remindersOpen = false;
		if (!clusterOpen) showCamera = false;
	}

	function formatTimeLabel(date: Date): string {
		const now = new Date();
		const diffMs = date.getTime() - now.getTime();
		const diffMin = Math.max(0, Math.ceil(diffMs / 60000));
		if (diffMin < 60) return m.app_ui_reminder_in_minutes({ count: diffMin });
		const diffH = Math.ceil(diffMin / 60);
		return m.app_ui_reminder_in_hours({ count: diffH });
	}

	function deleteReminder(id?: number) {
		if (id === undefined) return;
		remindersOpen = false;
		onDeleteReminder?.(id);
	}

	function dismissRecentFired(id?: number) {
		if (id === undefined) return;
		onDismissRecentFired?.(id);
	}

	async function launchOverlay() {
		try {
			const { invoke } = await import('@tauri-apps/api/core');
			const { getCurrentWindow } = await import('@tauri-apps/api/window');

			// Show overlay and hide main window
			await invoke('show_overlay');
			const mainWindow = getCurrentWindow();
			await mainWindow.hide();
		} catch (e) {
			console.error('Failed to launch overlay:', e);
		}
	}
</script>

<div class="top-right-buttons" bind:this={rootEl}>
	<div class="button-row">
		{#if profilesEnabled}
			{#await import('$lib/profiles/SwitchCompanion.svelte') then picker}
				<picker.default />
			{/await}
		{/if}
		<div class="reminder-wrapper">
			<button
				class="btn btn-secondary btn-icon reminder-trigger"
				aria-expanded={remindersOpen}
				onclick={() => (remindersOpen = !remindersOpen)}
				aria-label={upcomingReminders.length > 0 ? m.app_ui_open_reminders_count({ count: upcomingReminders.length }) : m.app_ui_open_reminders()}
				title={m.app_ui_open_reminders()}
			>
				<Icon name="bell" size={16} />
				{#if upcomingReminders.length > 0}
					<span class="reminder-badge">{upcomingReminders.length}</span>
				{/if}
			</button>
			{#if remindersOpen}
				<div class="reminder-dropdown">
					<div class="reminder-header">{m.app_ui_open_tasks()}</div>
					{#if upcomingReminders.length === 0}
						<div class="reminder-empty">{m.app_ui_no_open_tasks()}</div>
					{:else}
						<ul class="reminder-list">
							{#each upcomingReminders as reminder (reminder.id)}
								<li class="reminder-item">
									<div class="reminder-text">
										<span class="reminder-content">{reminder.content}</span>
										<span class="reminder-time">{formatTimeLabel(reminder.triggerAt)}</span>
									</div>
									<button
										class="reminder-delete"
										onclick={() => deleteReminder(reminder.id)}
										aria-label={m.app_ui_delete_reminder()}
										title={m.app_ui_delete_reminder()}
									>
										<Icon name="trash" size={14} />
									</button>
								</li>
							{/each}
						</ul>
					{/if}

					{#if recentFired.length > 0}
						<div class="reminder-header reminder-header--fired">{m.app_ui_fired_or_missed()}</div>
						<ul class="reminder-list">
							{#each recentFired as reminder (reminder.id)}
								<li class="reminder-item reminder-item--fired">
									<div class="reminder-text">
										<span class="reminder-content">{reminder.content}</span>
										<span class="reminder-time">{formatTimeLabel(reminder.triggerAt)}</span>
									</div>
									<button
										class="reminder-delete"
										onclick={() => dismissRecentFired(reminder.id)}
										aria-label={m.app_ui_dismiss_reminder()}
										title={m.app_ui_dismiss_reminder()}
									>
										<Icon name="check" size={14} />
									</button>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			{/if}
		</div>
		{#if showOverlayBtn}
			<button class="btn btn-primary btn-icon" onclick={launchOverlay} aria-label={m.app_ui_launch_overlay()} title={m.app_ui_launch_overlay_mode()}>
				<Icon name="monitor" size={16} />
			</button>
		{/if}
		<button class="btn btn-secondary btn-icon" onclick={(event) => { event.currentTarget.focus(); onInfoClick(); }} aria-label={m.app_ui_app_info()}>
			<Icon name="info" size={16} />
		</button>
		<button
			class="btn btn-secondary btn-icon cluster-trigger"
			onclick={toggleCluster}
			aria-label={m.app_ui_controls()}
			aria-expanded={clusterOpen}
			title={m.app_ui_controls()}
		>
			<Icon name={clusterOpen ? 'x' : 'sliders'} size={16} />
		</button>
	</div>

	{#if clusterOpen}
		<div class="cluster">
			<button
				class="btn btn-secondary btn-icon cluster-item"
				style="--i: 0"
				onclick={() => goto(localPath('app', '/settings'))}
				aria-label={m.app_ui_settings()}
				title={m.app_ui_settings()}
			>
				<Icon name="settings" size={16} />
			</button>
			<button
				class="btn btn-secondary btn-icon cluster-item"
				aria-expanded={showCamera}
				style="--i: 1"
				onclick={() => (showCamera = !showCamera)}
				aria-label={m.app_overlay_camera_settings()}
				title={m.app_overlay_camera()}
			>
				<Icon name="video" size={16} />
			</button>
			<button
				class="btn btn-secondary btn-icon cluster-item"
				style="--i: 2"
				onclick={() => (colorMode = cycleColorMode())}
				aria-label={themeLabel}
				title={themeLabel}
			>
				<Icon name={themeIcon} size={16} />
			</button>
			<button
				class="btn btn-secondary btn-icon cluster-item"
				aria-pressed={arStore.active}
				style="--i: 3"
				onclick={handleArClick}
				aria-label={arStore.active ? m.app_ui_exit_ar() : m.app_ui_enter_ar()}
				title={arStore.active ? m.app_ui_exit_ar() : m.app_ui_view_in_ar()}
			>
				<Icon name="cube" size={16} />
			</button>
		</div>

		{#if showCamera}
			<div class="camera-anchor">
				<CameraSettingsPanel onclose={() => (showCamera = false)} />
			</div>
		{/if}
	{/if}
</div>

{#if showArModal}
	<ArUnsupportedModal onclose={() => (showArModal = false)} />
{/if}

<style>
	.top-right-buttons {
		position: fixed;
		top: 1rem;
		right: 1rem;
		z-index: 50;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
	}

	.button-row {
		display: flex;
		gap: 0.5rem;
	}

	/* Expanded column hangs below the trigger */
	.cluster {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}

	.cluster-item {
		animation: clusterIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) both;
		animation-delay: calc(var(--i) * 45ms);
	}

	@keyframes clusterIn {
		from {
			opacity: 0;
			transform: translateY(-8px) scale(0.9);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	.camera-anchor {
		position: absolute;
		top: 3.25rem;
		right: 3.25rem;
	}


	.reminder-wrapper {
		position: relative;
	}

	.reminder-badge {
		position: absolute;
		top: -2px;
		right: -2px;
		min-width: 18px;
		height: 18px;
		padding: 0 5px;
		background: var(--color-error-fill);
		color: var(--color-error-contrast);
		font-size: 10px;
		font-weight: 700;
		border-radius: 9px;
		display: flex;
		align-items: center;
		justify-content: center;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
	}

	.reminder-dropdown {
		position: absolute;
		top: calc(100% + 8px);
		right: 0;
		width: 280px;
		max-height: 320px;
		overflow-y: auto;
		padding: 0.75rem;
		z-index: 60;
	}

	.reminder-header { font-size: 12px; font-weight: 500; color: var(--text-secondary); margin-bottom: 8px; padding: 0 4px; }

	.reminder-header--fired {
		margin-top: 0.75rem;
		color: var(--color-error);
	}

	.reminder-empty {
		font-size: 0.85rem;
		color: var(--text-secondary);
		padding: 0.75rem 0.25rem;
		text-align: center;
	}

	.reminder-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	.reminder-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.5rem;
		background: var(--bg-secondary);
		border-radius: var(--radius-md);
		transition: background 0.15s ease;
	}

	.reminder-item:hover {
		background: var(--bg-primary);
	}

	.reminder-text {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		min-width: 0;
		flex: 1;
	}

	.reminder-content {
		font-size: 0.85rem;
		color: var(--text-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.reminder-time {
		font-size: 0.75rem;
		color: var(--text-secondary);
	}

	.reminder-delete {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		padding: 0;
		background: transparent;
		border: 1px solid var(--border-light);
		border-radius: var(--control-radius);
		color: var(--text-secondary);
		cursor: pointer;
		transition: color 0.15s ease, background 0.15s ease;
		flex-shrink: 0;
	}

	.reminder-delete:hover {
		color: var(--color-error);
		background: color-mix(in srgb, var(--color-error) 10%, transparent);
	}
</style>
