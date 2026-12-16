<script lang="ts">
	import { imageSearchStore } from '$lib/stores/image-search.svelte'
	import { m } from '$lib/paraglide/messages'
	import {
		closeImages,
		fetchImageAsDataUrl,
		imageFetchCapability,
		openImageResult,
		searchImages,
		type ImageFetchCapability
	} from '$lib/services/image-search'
	import { mcpStore } from '$lib/stores/mcp.svelte'
	import { Icon } from '$lib/components/ui'
	import { isRasterImageDataUrl } from '$lib/utils/image-mime'
	import {
		canLoadMoreImages,
		imageOpenLabel,
		imageSearchErrorCopy
	} from '$lib/utils/image-search'
	import { onMount } from 'svelte'
	import { displayStore } from '$lib/stores/display.svelte'
	import { STORAGE_INVENTORY } from '$lib/db/storage-inventory'

	// The panel never blocks the page: it sits beside the companion instead of
	// over it, and the loading state is a small status pill rather than a modal.
	let panelEl: HTMLElement | undefined = $state()
	let previouslyFocused: HTMLElement | null = null
	const visible = $derived(imageSearchStore.isVisible)
	const loadingFresh = $derived(
		imageSearchStore.isOpen &&
			imageSearchStore.status === 'loading' &&
			imageSearchStore.results.length === 0
	)
	const errorCopy = $derived(
		imageSearchErrorCopy(
			imageSearchStore.error?.code ?? 'search_failed',
			imageSearchStore.currentQuery
		)
	)
	const currentTool = $derived(
		imageSearchStore.tool
			? mcpStore.tools.find(
					(entry) =>
						entry.serverId === imageSearchStore.tool?.serverId &&
						entry.name === imageSearchStore.tool?.toolName
				)
			: undefined
	)
	const canLoadMore = $derived(
		!!currentTool && canLoadMoreImages(currentTool, imageSearchStore.currentPage)
	)
	let openError = $state<string | null>(null)
	let moreBusy = $state(false)

	$effect(() => {
		const error = imageSearchStore.error
		if (error && import.meta.env.DEV) console.debug('[image-search]', error.code, error.message)
	})

	// Floating panel geometry. The default position keeps the chat input clear:
	// with a docked chat window the panel takes the opposite side.
	const PANEL_KEY = STORAGE_INVENTORY.localStorage.imagePanelRect
	const MIN_WIDTH = 320
	const MIN_HEIGHT = 240
	const EDGE = 8
	type PanelRect = { x: number; y: number; w: number; h: number }

	let rect = $state<PanelRect | null>(null)
	let compact = $state(false)
	let drag = $state<{ px: number; py: number; x: number; y: number } | null>(null)
	let resize = $state<{ px: number; py: number; w: number; h: number } | null>(null)

	function clampRect(r: PanelRect): PanelRect {
		const vw = window.innerWidth
		const vh = window.innerHeight
		const w = Math.min(Math.max(r.w, MIN_WIDTH), Math.max(MIN_WIDTH, vw - EDGE * 2))
		const h = Math.min(Math.max(r.h, MIN_HEIGHT), Math.max(MIN_HEIGHT, vh - EDGE * 2))
		const x = Math.min(Math.max(r.x, EDGE), Math.max(EDGE, vw - w - EDGE))
		const y = Math.min(Math.max(r.y, EDGE), Math.max(EDGE, vh - h - EDGE))
		return { x, y, w, h }
	}

	function defaultRect(): PanelRect {
		const vw = window.innerWidth
		const vh = window.innerHeight
		const w = Math.min(420, Math.max(MIN_WIDTH, vw - EDGE * 2))
		const h = Math.min(Math.round(vh * 0.6), 560, vh - 160)
		const docked = displayStore.chatDisplayMode === 'sidebar'
		const dockLeft = docked && displayStore.sidebarPosition === 'left'
		const x = dockLeft ? vw - w - EDGE : docked ? EDGE : vw - w - EDGE
		return clampRect({ x, y: 68, w, h })
	}

	function saveRect() {
		if (!rect || compact) return
		localStorage.setItem(PANEL_KEY, JSON.stringify(rect))
	}

	onMount(() => {
		const mq = window.matchMedia('(max-width: 900px)')
		const updateCompact = () => {
			compact = mq.matches
		}
		updateCompact()
		mq.addEventListener('change', updateCompact)
		const saved = localStorage.getItem(PANEL_KEY)
		if (saved) {
			try {
				const parsed = JSON.parse(saved) as Partial<PanelRect>
				if ([parsed.x, parsed.y, parsed.w, parsed.h].every((n) => typeof n === 'number' && Number.isFinite(n))) {
					rect = clampRect(parsed as PanelRect)
				}
			} catch {
				// Malformed position: fall back to the default.
			}
		}
		if (!rect) rect = defaultRect()
		const onResize = () => {
			if (rect) rect = clampRect(rect)
		}
		window.addEventListener('resize', onResize)
		return () => {
			mq.removeEventListener('change', updateCompact)
			window.removeEventListener('resize', onResize)
		}
	})

	function startDrag(e: PointerEvent) {
		if (compact || !rect) return
		if ((e.target as Element).closest('button')) return
		e.preventDefault()
		drag = { px: e.clientX, py: e.clientY, x: rect.x, y: rect.y }
	}

	function startResize(e: PointerEvent) {
		if (compact || !rect) return
		e.preventDefault()
		e.stopPropagation()
		resize = { px: e.clientX, py: e.clientY, w: rect.w, h: rect.h }
	}

	function onPointerMove(e: PointerEvent) {
		if (!rect) return
		if (drag) {
			rect = clampRect({ ...rect, x: drag.x + (e.clientX - drag.px), y: drag.y + (e.clientY - drag.py) })
		} else if (resize) {
			rect = clampRect({ ...rect, w: resize.w + (e.clientX - resize.px), h: resize.h + (e.clientY - resize.py) })
		}
	}

	function endPointer() {
		if (!drag && !resize) return
		drag = null
		resize = null
		saveRect()
	}

	// Thumbnails go through the MCP file-fetch tool, never straight from the
	// source host. Without that tool the card keeps a neutral placeholder.
	type ThumbStatus = 'loading' | 'missing' | 'limited'
	let thumbUrls = $state<Record<string, string>>({})
	let thumbStatus = $state<Record<string, ThumbStatus>>({})
	let thumbAttempt = $state(0)
	let fetchCap = $state<ImageFetchCapability | null>(null)
	const started = new Set<string>()
	let lastResults: unknown = null
	let loadSeq = 0
	const anyMissing = $derived(
		Object.values(thumbStatus).some((status) => status === 'missing' || status === 'limited')
	)

	async function loadPreviews(results: typeof imageSearchStore.results) {
		const seq = ++loadSeq
		const cap = await imageFetchCapability()
		if (seq !== loadSeq) return
		fetchCap = cap
		const pending: string[] = []
		let firstExternal = true
		for (let i = 0; i < results.length; i++) {
			const url = results[i].thumbnail
			if (!url || started.has(url)) continue
			started.add(url)
			if (url.startsWith('data:')) {
				if (isRasterImageDataUrl(url)) thumbUrls[url] = url
				else thumbStatus[url] = 'missing'
				continue
			}
			if (cap.asksFirst) {
				// One confirmation is tolerable; one per picture is not. Load the
				// first external preview and explain the rest.
				if (firstExternal) {
					firstExternal = false
					pending.push(url)
				} else {
					thumbStatus[url] = 'limited'
				}
			} else {
				pending.push(url)
			}
		}
		await Promise.all(
			pending.map(async (url) => {
				thumbStatus[url] = 'loading'
				try {
					const dataUrl = await fetchImageAsDataUrl(url, { confirm: cap.asksFirst })
					if (seq !== loadSeq) return
					if (dataUrl) {
						thumbUrls[url] = dataUrl
						delete thumbStatus[url]
					} else {
						thumbStatus[url] = 'missing'
					}
				} catch {
					// Declining the confirmation keeps the placeholder.
					if (seq === loadSeq) thumbStatus[url] = 'missing'
				}
			})
		)
	}

	$effect(() => {
		// Re-run when the retry button bumps the counter.
		if (thumbAttempt < 0) return
		// A new search starts with fresh preview state; stale missing entries
		// must not keep the hint visible for a later, healthy search.
		const results = imageSearchStore.results
		if (results !== lastResults) {
			lastResults = results
			started.clear()
			thumbUrls = {}
			thumbStatus = {}
			openError = null
		}
		void loadPreviews(results)
	})

	let focusMoved = false

	$effect(() => {
		if (visible) {
			previouslyFocused = document.activeElement as HTMLElement | null
			const active = document.activeElement as HTMLElement | null
			// The panel is not modal: never pull focus out of a field the user is
			// typing in just because pictures arrived.
			const typing =
				!!active &&
				(active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)
			if (!typing) {
				panelEl?.focus()
				focusMoved = true
			} else {
				focusMoved = false
			}
		} else if (focusMoved) {
			previouslyFocused?.focus()
			previouslyFocused = null
			focusMoved = false
		}
	})

	function closePictures() {
		closeImages()
		imageSearchStore.closeModal()
		// Base64 previews can be several megabytes; drop them with the panel.
		loadSeq++
		thumbUrls = {}
		thumbStatus = {}
		started.clear()
		lastResults = null
		openError = null
	}

	function handleKeydown(e: KeyboardEvent) {
		if (!visible || e.key !== 'Escape') return
		const target = e.target as HTMLElement | null
		const typing =
			!!target &&
			(target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
		// Escape in the composer belongs to the composer, not the panel.
		if (typing && !panelEl?.contains(target)) return
		e.preventDefault()
		closePictures()
	}

	function openImageLabel(url: string): string {
		return imageOpenLabel(url) === 'Open source' ? m.app_ui_open_source() : m.app_ui_open_picture();
	}

	async function openImage(url: string) {
		openError = null
		const outcome = await openImageResult(url)
		if (outcome === 'blocked') {
			openError = m.app_ui_search_open_blocked()
		} else if (outcome === 'failed') {
			openError = m.app_ui_search_open_failed()
		}
	}

	async function loadMore() {
		const query = imageSearchStore.currentQuery
		if (moreBusy || !query || !canLoadMore || imageSearchStore.status === 'loading') return
		moreBusy = true
		openError = null
		try {
			await searchImages(query, imageSearchStore.currentPage + 1)
		} finally {
			moreBusy = false
		}
	}

	// A click on a card moves the focus; her "what is on screen" then refers to
	// that picture. The open button is separate, so selecting never navigates.
	function selectImage(index: number) {
		imageSearchStore.setFocus(index)
	}

	function retryPreviews() {
		started.clear()
		thumbUrls = {}
		thumbStatus = {}
		thumbAttempt++
	}
</script>

<svelte:window onkeydown={handleKeydown} onpointermove={onPointerMove} onpointerup={endPointer} />

{#if loadingFresh}
	<div class="search-status" role="status" aria-live="polite">
		<Icon name="refresh" size={16} />
		<span>{m.app_ui_searching_pictures()}</span>
		<button class="status-cancel" onclick={closePictures} aria-label={m.app_ui_cancel_picture_search()}>
			<Icon name="x" size={12} />
		</button>
	</div>
{/if}

{#if visible}
	<div
		class="image-panel-anchor"
		style:left={compact ? undefined : `${rect?.x ?? 0}px`}
		style:top={compact ? undefined : `${rect?.y ?? 0}px`}
		style:width={compact ? undefined : `${rect?.w ?? 420}px`}
		style:height={compact ? undefined : `${rect?.h ?? 480}px`}
	>
		<div
			class="modal-container"
			bind:this={panelEl}
			role="dialog"
			aria-labelledby="image-search-title"
			tabindex="-1"
		>
			<!-- Header -->
			<!-- svelte-ignore a11y_no_static_element_interactions -- dragging is a pointer-only affordance; closing stays keyboard-accessible -->
			<div class="modal-header" class:dragging={drag !== null} onpointerdown={startDrag}>
				<div class="modal-title">
					<Icon name="image" size={18} />
					<h2 id="image-search-title">{m.app_ui_pictures()}</h2>
					{#if imageSearchStore.currentQuery}
						<span class="query-label">{imageSearchStore.currentQuery}</span>
					{/if}
				</div>
				<button class="close-btn" onclick={() => closePictures()} aria-label={m.app_ui_close()}>
					<Icon name="x" size={14} />
				</button>
			</div>

			<!-- Content -->
			<div class="modal-content">
				{#if anyMissing}
					<p class="thumb-hint" role="status">
						{#if !fetchCap?.available}
							{m.app_ui_thumb_no_tool_before()}
							<code>fetch_file_from_url</code>
							{m.app_ui_thumb_no_tool_after()}
							<button type="button" class="thumb-retry" onclick={retryPreviews}>{m.app_ui_thumb_retry()}</button>{m.app_ui_thumb_end()}
						{:else if fetchCap.blocked}
							<code>fetch_file_from_url</code>
							{m.app_ui_thumb_blocked_mid()}
							<code>PUBLIC_MCP_CONFIRM_TOOLS</code>{m.app_ui_thumb_blocked_after()}
							<button type="button" class="thumb-retry" onclick={retryPreviews}>{m.app_ui_thumb_retry()}</button>{m.app_ui_thumb_end()}
						{:else if fetchCap.asksFirst}
							{m.app_ui_thumb_ask_before_on()}
							<button type="button" class="thumb-retry" onclick={retryPreviews}>{m.app_ui_thumb_retry()}</button>{m.app_ui_thumb_end()}
						{:else}
							{m.app_ui_thumb_missing_before()}
							<button type="button" class="thumb-retry" onclick={retryPreviews}>{m.app_ui_thumb_retry()}</button>
							{m.app_ui_thumb_missing_after()}
						{/if}
					</p>
				{/if}
				{#if openError}
					<p class="open-error" role="alert">{openError}</p>
				{/if}
				{#if imageSearchStore.status === 'error'}
					<div class="empty-state" role="alert">
						<Icon name="alert" size={32} />
						<p>{errorCopy.message}</p>
						{#if errorCopy.settings}
							<a class="settings-link" href="/app/settings/mcp">{m.app_ui_open_settings_mcp()}</a>
						{/if}
					</div>
				{:else if imageSearchStore.results.length === 0}
					<div class="empty-state">
						<Icon name="image" size={32} />
						<p>{m.app_ui_no_pictures_found()}</p>
					</div>
				{:else}
					{#if imageSearchStore.status === 'loading'}
						<p class="panel-notice" role="status">{m.app_ui_loading_pictures()}</p>
					{:else if imageSearchStore.notice}
						<p class="panel-notice" role="status">{imageSearchStore.notice}</p>
					{/if}
					<div class="image-grid" role="radiogroup" aria-label={m.app_ui_shown_pictures()}>
						{#each imageSearchStore.results as result, i}
							<div class="image-card" class:focused={i === imageSearchStore.focusedIndex}>
								<label class="image-select">
									<input
										type="radio"
										name="image-focus"
										value={i}
										checked={i === imageSearchStore.focusedIndex}
										onchange={() => selectImage(i)}
										class="sr-only"
									/>
									<div class="image-thumb">
										{#if thumbUrls[result.thumbnail]}
											<img
												src={thumbUrls[result.thumbnail]}
												alt={result.title}
												loading="lazy"
												onerror={() => {
													delete thumbUrls[result.thumbnail]
													thumbStatus[result.thumbnail] = 'missing'
												}}
											/>
										{:else}
											<div class="thumb-placeholder" aria-label={m.app_ui_thumbnail_not_loaded()}>
												<Icon name={thumbStatus[result.thumbnail] === 'loading' ? 'refresh' : 'image'} size={22} />
											</div>
										{/if}
									</div>
									<div class="image-meta">
										<span class="image-title" title={result.title}>{result.title}</span>
										<span class="image-source">
											{result.source}{#if result.license} · {result.license}{/if}
										</span>
										{#if result.attribution}
											<span class="image-attribution" title={result.attribution}>{result.attribution}</span>
										{/if}
									</div>
								</label>
								<button
									class="open-btn"
									onclick={() => openImage(result.url)}
									aria-label={`${openImageLabel(result.url)}: ${result.title}`}
									title={openImageLabel(result.url)}
								>
									<span>{openImageLabel(result.url)}</span>
									<Icon name="external-link" size={13} />
								</button>
							</div>
						{/each}
					</div>
					<div class="panel-footer">
						{#if imageSearchStore.tool}
							<span
								class="provider-label"
								title={`${imageSearchStore.tool.serverName} · ${imageSearchStore.tool.toolName}`}
							>
								{m.app_ui_via_provider({ name: imageSearchStore.tool.serverName })}
							</span>
						{/if}
						{#if canLoadMore}
							<button
								type="button"
								class="more-btn"
								onclick={loadMore}
								disabled={moreBusy || imageSearchStore.status === 'loading'}
								aria-label={m.app_ui_more_pictures()}
							>
								{moreBusy || imageSearchStore.status === 'loading' ? m.app_ui_loading() : m.app_ui_more_pictures()}
							</button>
						{/if}
					</div>
				{/if}
			</div>
			<button type="button" class="resize-grip" tabindex="-1" aria-label={m.app_ui_resize_picture_panel()} onpointerdown={startResize}></button>
		</div>
	</div>
{/if}

<style>
	/* Non-blocking status while the search runs: no dialog, no backdrop. */
	.search-status {
		position: fixed;
		left: 50%;
		bottom: 7.5rem;
		transform: translateX(-50%);
		z-index: 1000;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		max-width: calc(100% - 2rem);
		padding: 0.5rem 0.6rem 0.5rem 0.85rem;
		border-radius: 999px;
		background: var(--bg-secondary);
		border: 1px solid var(--border-color);
		box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
		color: var(--text-secondary);
		font-size: 0.8rem;
	}

	.search-status > :global(svg) {
		animation: spin 1s linear infinite;
	}

	.status-cancel {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--text-tertiary);
		cursor: pointer;
	}

	.status-cancel:hover {
		background: var(--bg-tertiary);
		color: var(--text-primary);
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.image-panel-anchor {
		position: fixed;
		z-index: 1000;
		display: flex;
		align-items: stretch;
		pointer-events: none;
	}

	.modal-container {
		position: relative;
		pointer-events: auto;
		width: 100%;
		height: 100%;
		display: flex;
		flex-direction: column;
		background: linear-gradient(180deg, rgba(255, 255, 255, 0.98) 0%, rgba(250, 250, 250, 0.98) 100%);
		border: 1px solid rgba(255, 255, 255, 0.6);
		border-radius: 16px;
		box-shadow:
			0 8px 40px rgba(0, 0, 0, 0.2),
			0 2px 12px rgba(0, 0, 0, 0.1),
			inset 0 1px 0 rgba(255, 255, 255, 0.9);
		overflow: hidden;
		animation: panelIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);
	}

	:global(.dark) .modal-container {
		background: linear-gradient(180deg, rgba(30, 30, 30, 0.95) 0%, rgba(20, 20, 20, 0.95) 100%);
		border-color: rgba(255, 255, 255, 0.1);
		box-shadow:
			0 8px 40px rgba(0, 0, 0, 0.5),
			0 2px 12px rgba(0, 0, 0, 0.4),
			inset 0 1px 0 rgba(255, 255, 255, 0.1);
	}

	.modal-container:focus {
		outline: none;
	}

	.resize-grip {
		position: absolute;
		right: 0;
		bottom: 0;
		width: 18px;
		height: 18px;
		padding: 0;
		border: 0;
		background: transparent;
		cursor: nwse-resize;
		touch-action: none;
	}

	.resize-grip::after {
		content: '';
		position: absolute;
		right: 4px;
		bottom: 4px;
		width: 8px;
		height: 8px;
		border-right: 2px solid var(--border-color);
		border-bottom: 2px solid var(--border-color);
		border-radius: 1px;
	}

	.thumb-hint {
		margin: 0 0 0.75rem;
		padding: 0.6rem 0.75rem;
		border: 1px solid color-mix(in srgb, var(--color-error) 35%, transparent);
		border-left: 3px solid var(--color-error);
		border-radius: 10px;
		background: color-mix(in srgb, var(--color-error) 8%, var(--bg-secondary));
		color: var(--color-error);
		font-size: 0.75rem;
		line-height: 1.45;
	}

	/* Informational limit next to the pictures; never an error panel. */
	.panel-notice {
		margin: 0 0 0.75rem;
		padding: 0.5rem 0.7rem;
		border-left: 3px solid var(--accent);
		border-radius: 8px;
		background: color-mix(in srgb, var(--accent) 8%, var(--bg-secondary));
		color: var(--text-secondary);
		font-size: 0.74rem;
		line-height: 1.45;
	}

	.thumb-hint code {
		font-size: 0.72rem;
	}

	.thumb-retry {
		padding: 0;
		border: 0;
		background: none;
		color: var(--color-accent, #3b82f6);
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}

	@keyframes panelIn {
		from {
			transform: translateX(24px);
			opacity: 0;
		}
		to {
			transform: translateX(0);
			opacity: 1;
		}
	}

	@keyframes sheetIn {
		from {
			transform: translateY(32px);
			opacity: 0;
		}
		to {
			transform: translateY(0);
			opacity: 1;
		}
	}

	/* Narrow windows and the overlay: a bottom sheet keeps the companion visible. */
	@media (max-width: 900px) {
		.search-status {
			bottom: calc(6.5rem + env(safe-area-inset-bottom, 0px));
		}

		.image-panel-anchor {
			left: calc(0.5rem + env(safe-area-inset-left, 0px));
			right: calc(0.5rem + env(safe-area-inset-right, 0px));
			top: auto;
			bottom: calc(6.5rem + env(safe-area-inset-bottom, 0px));
			width: auto;
			height: auto;
			max-height: min(60dvh, 60vh, 560px);
		}

		.resize-grip {
			display: none;
		}

		.modal-container {
			height: auto;
			max-height: 100%;
			border-radius: 16px 16px 0 0;
			animation: sheetIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);
		}
	}

	/* ── Touch-friendly scrollbar ── */
	.modal-content::-webkit-scrollbar {
		width: 12px;
	}

	.modal-content::-webkit-scrollbar-track {
		background: transparent;
	}

	.modal-content::-webkit-scrollbar-thumb {
		background: rgba(0, 0, 0, 0.2);
		border-radius: 999px;
		border: 3px solid transparent;
		background-clip: padding-box;
	}

	.modal-content::-webkit-scrollbar-thumb:hover {
		background: rgba(0, 0, 0, 0.35);
	}

	:global(.dark) .modal-content::-webkit-scrollbar-thumb {
		background: rgba(255, 255, 255, 0.2);
	}

	:global(.dark) .modal-content::-webkit-scrollbar-thumb:hover {
		background: rgba(255, 255, 255, 0.35);
	}

	/* Firefox */
	.modal-content {
		scrollbar-width: auto;
		scrollbar-color: rgba(0, 0, 0, 0.2) transparent;
		/* Prevent scroll propagation to background page */
		overscroll-behavior: contain;
		touch-action: pan-y;
	}

	:global(.dark) .modal-content {
		scrollbar-color: rgba(255, 255, 255, 0.2) transparent;
	}

	.modal-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 1rem 1.25rem;
		border-bottom: 1px solid rgba(0, 0, 0, 0.06);
		flex-shrink: 0;
		cursor: grab;
		touch-action: none;
		user-select: none;
	}

	.modal-header.dragging {
		cursor: grabbing;
	}

	:global(.dark) .modal-header {
		border-bottom-color: rgba(255, 255, 255, 0.06);
	}

	.modal-title {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		color: var(--text-primary);
	}

	.modal-title h2 {
		margin: 0;
		font-size: 1rem;
		font-weight: 700;
	}

	.query-label {
		font-size: 0.75rem;
		color: var(--text-tertiary);
		background: var(--bg-tertiary);
		padding: 0.2rem 0.6rem;
		border-radius: 999px;
		max-width: 200px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.close-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		background: linear-gradient(180deg, #f5f5f5 0%, #e8e8e8 100%);
		border: 1px solid rgba(0, 0, 0, 0.1);
		border-radius: 50%;
		color: var(--text-tertiary);
		cursor: pointer;
		transition: all 0.15s;
		box-shadow:
			0 2px 4px rgba(0, 0, 0, 0.08),
			inset 0 1px 0 rgba(255, 255, 255, 0.8);
	}

	:global(.dark) .close-btn {
		background: linear-gradient(180deg, #333333 0%, #262626 100%);
		border-color: rgba(255, 255, 255, 0.1);
		box-shadow:
			0 2px 4px rgba(0, 0, 0, 0.3),
			inset 0 1px 0 rgba(255, 255, 255, 0.1);
	}

	.close-btn:hover {
		background: linear-gradient(180deg, #e8e8e8 0%, #d8d8d8 100%);
		color: var(--text-primary);
		transform: scale(1.05);
	}

	:global(.dark) .close-btn:hover {
		background: linear-gradient(180deg, #404040 0%, #333333 100%);
	}

	.modal-content {
		flex: 1;
		overflow-y: auto;
		padding: 0.75rem 1rem 1rem;
		min-height: 0;
	}

	.image-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
		gap: 0.75rem;
	}

	.image-card {
		display: flex;
		flex-direction: column;
		position: relative;
		background: linear-gradient(180deg, #ffffff 0%, #f5f5f5 100%);
		border: 1px solid rgba(0, 0, 0, 0.08);
		border-radius: 16px;
		overflow: hidden;
		transition: all 0.15s ease-out;
		box-shadow:
			0 3px 10px rgba(0, 0, 0, 0.06),
			0 1px 3px rgba(0, 0, 0, 0.04),
			inset 0 1px 0 rgba(255, 255, 255, 0.9);
		padding: 0;
		text-align: left;
	}

	.image-select {
		display: flex;
		flex-direction: column;
		cursor: pointer;
	}

	.image-card.focused {
		border-color: var(--accent);
		box-shadow:
			0 0 0 2px var(--accent),
			0 6px 18px rgba(0, 0, 0, 0.12);
	}

	:global(.dark) .image-card.focused {
		box-shadow:
			0 0 0 2px var(--accent),
			0 6px 18px rgba(0, 0, 0, 0.45);
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	.open-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.3rem;
		width: 100%;
		padding: 0.45rem 0.5rem;
		border: 0;
		border-top: 1px solid rgba(0, 0, 0, 0.07);
		background: transparent;
		color: var(--text-secondary);
		font-size: 0.68rem;
		font-weight: 600;
		cursor: pointer;
		transition: background 0.15s, color 0.15s;
	}

	.open-btn:hover {
		background: var(--bg-tertiary);
		color: var(--text-primary);
	}

	:global(.dark) .open-btn {
		border-top-color: rgba(255, 255, 255, 0.08);
	}

	:global(.dark) .image-card {
		background: linear-gradient(180deg, #2a2a2a 0%, #1f1f1f 100%);
		border-color: rgba(255, 255, 255, 0.08);
		box-shadow:
			0 3px 10px rgba(0, 0, 0, 0.25),
			0 1px 3px rgba(0, 0, 0, 0.15),
			inset 0 1px 0 rgba(255, 255, 255, 0.05);
	}

	.image-card:hover {
		transform: translateY(-3px);
		box-shadow:
			0 8px 24px rgba(0, 0, 0, 0.12),
			0 4px 8px rgba(0, 0, 0, 0.08),
			inset 0 1px 0 rgba(255, 255, 255, 0.9);
	}

	:global(.dark) .image-card:hover {
		box-shadow:
			0 8px 24px rgba(0, 0, 0, 0.4),
			0 4px 8px rgba(0, 0, 0, 0.25),
			inset 0 1px 0 rgba(255, 255, 255, 0.08);
	}

	.image-thumb {
		aspect-ratio: 1;
		overflow: hidden;
		background: var(--bg-tertiary);
	}

	.image-thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: transform 0.2s ease-out;
	}

	.thumb-placeholder {
		width: 100%;
		height: 100%;
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--text-tertiary);
	}

	.image-card:hover .image-thumb img {
		transform: scale(1.05);
	}

	.image-meta {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		padding: 0.5rem 0.625rem 0.625rem;
		min-width: 0;
	}

	.image-title {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-primary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.image-source {
		font-size: 0.65rem;
		color: var(--text-tertiary);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.panel-footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		margin-top: 0.85rem;
		padding-top: 0.65rem;
		border-top: 1px solid rgba(0, 0, 0, 0.06);
	}

	:global(.dark) .panel-footer {
		border-top-color: rgba(255, 255, 255, 0.08);
	}

	.provider-label {
		font-size: 0.68rem;
		color: var(--text-tertiary);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.more-btn {
		margin-left: auto;
		padding: 0.35rem 0.7rem;
		border: 1px solid var(--border-color);
		border-radius: 999px;
		background: var(--bg-secondary);
		color: var(--text-primary);
		font-size: 0.72rem;
		font-weight: 600;
		cursor: pointer;
	}

	.more-btn:hover:not(:disabled) {
		background: var(--bg-tertiary);
	}

	.more-btn:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.open-error {
		margin: 0 0 0.75rem;
		padding: 0.5rem 0.65rem;
		border-left: 3px solid var(--color-error);
		border-radius: 8px;
		background: color-mix(in srgb, var(--color-error) 8%, var(--bg-secondary));
		color: var(--color-error);
		font-size: 0.72rem;
	}

	/* Empty state */
	.settings-link {
		color: var(--accent);
		font-size: 0.8rem;
		text-decoration: underline;
	}

	.empty-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.75rem;
		padding: 3rem 1rem;
		color: var(--text-tertiary);
	}

	.empty-state p {
		margin: 0;
		font-size: 0.875rem;
	}
</style>
