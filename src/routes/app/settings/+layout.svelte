<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import './settings-page.css';
	import { page } from '$app/stores';
	import { Icon } from '$lib/components/ui';
	import { localPath } from '$lib/config/links';
	import { mcpStore } from '$lib/stores/mcp.svelte';
	import Select from '$lib/components/ui/Select.svelte';
	import { getLocale, setLocale, type Locale } from '$lib/paraglide/runtime';
	import { profilesEnabled } from '$lib/profiles/runtime';
	import { profileManager, profileError } from '$lib/profiles/manager.svelte';
	import { SwitchFailure } from '$lib/profiles/coordination';
	import { m } from '$lib/paraglide/messages';

	let { children } = $props();
	let query = $state('');
	let locale = $state(getLocale());
	let languageError = $state('');
	const localeOptions = [
		{ value: 'en', label: 'English' },
		{ value: 'ja', label: '日本語' },
		{ value: 'ru', label: 'Русский' }
	] as const;
	async function changeLocale(next: Locale) {
		languageError = '';
		const current = getLocale();
		if (next === current) return;
		try {
			if (profilesEnabled) await profileManager.changeLanguage(next);
			else await setLocale(next, { reload: true });
		} catch (error) {
			locale = current;
			languageError = error instanceof SwitchFailure ? profileError(error) : m.app_set_language_failed();
		}
	}
	let searchInput: HTMLInputElement;
	const navItems = $derived([
		{ href: localPath('app', '/settings/persona'), label: m.app_set_nav_character(), icon: 'persona', keywords: 'avatar personality name companion mode system prompt instructions' },
		{ href: localPath('app', '/settings/display'), label: m.app_set_nav_display(), icon: 'monitor', keywords: 'appearance theme light dark chat typing screen awake layout' },
		{ href: localPath('app', '/settings/animations'), label: m.app_set_nav_animations(), icon: 'play', keywords: 'vrma emote gesture upload motion library idle thinking' },
		{ href: localPath('app', '/settings/llm'), label: m.app_set_nav_llm(), icon: 'brain', keywords: 'ai provider api model language context vision image photo' },
		{ href: localPath('app', '/settings/tts'), label: m.app_set_nav_tts(), icon: 'volume', keywords: 'speech voice audio omnivoice elevenlabs fish audio' },
		{ href: localPath('app', '/settings/stt'), label: m.app_set_nav_stt(), icon: 'mic', keywords: 'microphone transcription speech recognition timeout whisper' },
		...(mcpStore.capability === 'none' ? [] : [{ href: localPath('app', '/settings/mcp'), label: m.app_set_nav_mcp(), icon: 'modules', keywords: 'servers tools integrations' }]),
		{ href: localPath('app', '/settings/memory'), label: m.app_set_nav_memory(), icon: 'brain', keywords: 'facts relationship memories graph' },
		{ href: localPath('app', '/settings/data'), label: m.app_set_nav_data(), icon: 'database', keywords: 'export import backup save' },
		{ href: localPath('app', '/settings/developer'), label: m.app_set_nav_developer(), icon: 'code', keywords: 'debug logs reset diagnostics' }
	]);
	const filteredItems = $derived(navItems.filter(item => `${item.label} ${item.keywords}`.toLowerCase().includes(query.trim().toLowerCase())));
	const currentPage = $derived(navItems.find(item => item.href === $page.url.pathname)?.label ?? m.app_set_settings());

	onMount(() => {
		if (mcpStore.capability === 'unknown') void mcpStore.detectCapability();
	});
	function handleKeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement;
		if (target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]')) return;
		if (event.key === '/') { event.preventDefault(); searchInput?.focus(); }
		if (event.key === 'Escape') { event.preventDefault(); void goto(localPath('app')); }
	}
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="settings-layout">
	<aside class="sidebar">
		<a class="sidebar-brand" href={localPath('app')} aria-label={m.app_set_home()}>
			<Icon name="chevron-left" size={16} />
			<span>Utsuwa</span>
		</a>
		<div class="settings-search">
			<Icon name="search" size={16} />
			<input bind:this={searchInput} bind:value={query} placeholder={m.app_set_search_settings()} aria-label={m.app_set_search_settings()}
				onkeydown={(event) => { if (event.key === 'Escape') { event.preventDefault(); query = ''; searchInput.blur(); } }} />
			<kbd>/</kbd>
		</div>
		<nav class="nav" aria-label={m.app_set_settings()}>
			{#each filteredItems as item}
				<a href={item.href} aria-label={item.label} title={item.label}
					aria-current={$page.url.pathname === item.href ? 'page' : undefined}
					class="nav-item" class:active={$page.url.pathname === item.href}>
					<Icon name={item.icon} size={16} /><span class="nav-label">{item.label}</span>
				</a>
			{:else}
				<p class="search-empty" role="status">{m.app_set_no_matching()}</p>
			{/each}
		</nav>
		<div class="sidebar-footer">
			<div class="locale-picker">
				<Select bind:value={locale} options={localeOptions} onchange={changeLocale} label={m.app_set_language()} />
			</div>
			<a href={localPath('app')} class="back-button" aria-label={m.app_set_back()}><Icon name="chevron-left" size={16} /><span>{m.app_set_back_to_companion()}</span><kbd>esc</kbd></a>
		</div>
	</aside>
	<main class="content">
		<header class="settings-topbar" aria-label={m.app_set_settings()}>
			<span>{m.app_set_settings()}</span><span class="separator">/</span><span class="current-page">{currentPage}</span>
		</header>
		{#if languageError}
			<div class="language-error" role="alert">
				<span>{languageError}</span>
				<button type="button" class="btn btn-ghost btn-icon" aria-label={m.app_ui_close()} onclick={() => languageError = ''}>
					<Icon name="x" size={16} />
				</button>
			</div>
		{/if}
		<div class="settings-content">{@render children()}</div>
	</main>
</div>

<style>
	.language-error { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 16px 12px; padding: 8px 12px; border-radius: var(--radius-control); font-size: 13px; color: var(--color-error-text); background: var(--color-error-bg); }
	.settings-layout { display: flex; height: 100%; min-height: 0; overflow: hidden; background: var(--bg-page); }
	.sidebar { width: 232px; flex-shrink: 0; display: flex; flex-direction: column; padding: 0 8px 8px; background: var(--t3-sidebar); border-right: 1px solid var(--t3-sidebar-border); }
	.sidebar-brand { height: 52px; display: flex; align-items: center; gap: 12px; padding: 0 12px; color: var(--t3-sidebar-foreground); font-weight: 600; text-decoration: none; font-size: 14px; }
	.settings-search { display: flex; align-items: center; gap: 8px; margin: 8px 0; padding: 0 10px; min-height: 32px; border-radius: var(--control-radius); color: var(--t3-sidebar-muted-foreground); }
	.settings-search input { min-width: 0; width: 100%; border: 0; background: transparent; font: inherit; color: var(--text-primary); font-size: 14px; outline: none; }
	.settings-search:focus-within { background: var(--control-bg); box-shadow: 0 0 0 2px var(--accent-muted); }
	.settings-search input::placeholder { color: var(--t3-sidebar-muted-foreground); }
	kbd { font-family: var(--font-mono); font-size: 11px; color: var(--text-secondary); }
	.nav { display: flex; flex-direction: column; gap: 2px; overflow-y: auto; }
	.nav-item { display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 7px 10px; border-radius: var(--control-radius); color: var(--t3-sidebar-muted-foreground); text-decoration: none; font-size: 14px; font-weight: 400; transition: background 150ms, color 150ms; }
	.nav-item:hover { background: var(--t3-sidebar-row-hover); color: var(--t3-sidebar-foreground); }
	.nav-item.active { background: var(--t3-sidebar-row-selected); color: var(--t3-sidebar-foreground); font-weight: 500; }
	.nav-label { flex: 1; }
	.sidebar-footer { margin-top: auto; padding-top: 16px; }
	.locale-picker { padding: 0 10px 8px; }
	.locale-picker :global(.ui-select-trigger) { width: 100%; }
	.back-button { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 6px 10px; border-radius: var(--control-radius); color: var(--t3-sidebar-muted-foreground); font-size: 13px; text-decoration: none; }
	.back-button:hover { background: var(--t3-sidebar-row-hover); color: var(--text-primary); }
	.back-button kbd { margin-left: auto; }
	.search-empty { font-size: 13px; color: var(--text-secondary); padding: 8px 10px; }
	.content { flex: 1; min-width: 0; min-height: 0; overflow: hidden; display: flex; flex-direction: column; background: var(--bg-page); }
	.settings-topbar { min-height: 52px; display: flex; align-items: center; gap: 12px; padding: 0 24px; color: var(--text-secondary); font-size: 14px; flex-shrink: 0; }
	.separator { opacity: 0.5; }
	.current-page { color: var(--text-primary); font-weight: 500; }
	.settings-content { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; padding: 24px 32px 32px; }
	@media (max-width: 1023px) and (min-width: 768px) { .sidebar { width: 200px; } .settings-content { padding: 20px; } }
	@media (max-width: 767px) {
		.settings-layout { flex-direction: column; }
		.sidebar {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr) auto;
			align-items: center;
			width: 100%;
			padding: 4px 8px 6px;
			border-right: 0;
			border-bottom: 1px solid var(--t3-sidebar-border);
		}
		.sidebar-brand { height: 44px; min-width: 44px; }
		.settings-search { min-width: 0; margin: 0 6px 0 0; }
		.nav { grid-column: 1 / -1; flex-direction: row; overflow-x: auto; scrollbar-width: none; }
		.nav-item { flex-shrink: 0; white-space: nowrap; min-height: 44px; }
		.sidebar-footer { grid-area: 1 / 3; padding: 0; margin: 0; }
		.locale-picker { padding: 0; }
		.locale-picker :global(.ui-select-trigger) { min-height: 44px; }
		.back-button, .settings-search kbd { display: none; }
		.settings-topbar { min-height: 44px; padding: 0 16px; font-size: 13px; }
		.settings-content { padding: 8px 16px calc(16px + env(safe-area-inset-bottom, 0px)); }
		.settings-search input { font-size: 16px; }
	}
	@media (max-width: 460px) {
		.sidebar-brand span { display: none; }
	}
</style>
