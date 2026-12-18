<script lang="ts">
	import { clearLookFiles } from '$lib/services/storage/looks';
	import { profilesEnabled } from '$lib/profiles/runtime';
	import { rangeProgress } from '$lib/utils/range-progress';
	import Select from '$lib/components/ui/Select.svelte';
	import { onDestroy } from 'svelte';
	import { vrmStore } from '$lib/stores/vrm.svelte';
	import { vrmGalleryStore } from '$lib/stores/vrm-gallery.svelte';
	import VrmScene from '$lib/components/vrm/VrmScene.svelte';
	import { Icon } from '$lib/components/ui';
	import * as THREE from 'three';
	import localforage from 'localforage';
	import { STORAGE_INVENTORY } from '$lib/db/storage-inventory';
	import { debugEventsStore, testEvents } from '$lib/stores/debug-events.svelte';
	import { goto } from '$app/navigation';
	import { localPath } from '$lib/config/links';
	import { quickTestFace, type QuickTest } from '$lib/engine/expression-compose';
	import { m } from '$lib/paraglide/messages';

	// Localized section headings for expression categories
	function devCategoryLabel(category: string): string {
		switch (category) {
			case 'eyes': return m.app_set_dev_cat_eyes();
			case 'brows': return m.app_set_dev_cat_brows();
			case 'mouth': return m.app_set_dev_cat_mouth();
			default: return m.app_set_dev_cat_other();
		}
	}

	// Material debug modes from @pixiv/three-vrm-materials-mtoon
	const materialDebugModes = [
		{ id: 'none', name: 'None (Normal Rendering)' },
		{ id: 'normal', name: 'Normals' },
		{ id: 'litShadeRate', name: 'Lit/Shade Rate' },
		{ id: 'uv', name: 'UV Coordinates' }
	];

	let currentDebugMode = $state('none');

	// Apply debug mode to all MToon materials in the VRM
	function setMaterialDebugMode(mode: string) {
		currentDebugMode = mode;
		const vrm = vrmStore.vrm;
		if (!vrm) return;

		vrm.scene.traverse((obj) => {
			if (obj instanceof THREE.Mesh && obj.material) {
				const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
				for (const mat of materials) {
					// Check if it's an MToon material (has debugMode property)
					if ('debugMode' in mat) {
						(mat as any).debugMode = mode;
						mat.needsUpdate = true;
					}
				}
			}
		});
	}

	// Expression categories for organization
	const expressionCategories = {
		eyes: [
			'eyeBlinkLeft',
			'eyeBlinkRight',
			'eyeLookDownLeft',
			'eyeLookDownRight',
			'eyeLookInLeft',
			'eyeLookInRight',
			'eyeLookOutLeft',
			'eyeLookOutRight',
			'eyeLookUpLeft',
			'eyeLookUpRight',
			'eyeSquintLeft',
			'eyeSquintRight',
			'eyeWideLeft',
			'eyeWideRight'
		],
		brows: [
			'browDownLeft',
			'browDownRight',
			'browInnerUp',
			'browOuterUpLeft',
			'browOuterUpRight'
		],
		mouth: [
			'jawForward',
			'jawLeft',
			'jawRight',
			'jawOpen',
			'mouthClose',
			'mouthFunnel',
			'mouthPucker',
			'mouthLeft',
			'mouthRight',
			'mouthSmileLeft',
			'mouthSmileRight',
			'mouthFrownLeft',
			'mouthFrownRight',
			'mouthDimpleLeft',
			'mouthDimpleRight',
			'mouthStretchLeft',
			'mouthStretchRight',
			'mouthRollLower',
			'mouthRollUpper',
			'mouthShrugLower',
			'mouthShrugUpper',
			'mouthPressLeft',
			'mouthPressRight',
			'mouthLowerDownLeft',
			'mouthLowerDownRight',
			'mouthUpperUpLeft',
			'mouthUpperUpRight'
		],
		other: [
			'cheekPuff',
			'cheekSquintLeft',
			'cheekSquintRight',
			'noseSneerLeft',
			'noseSneerRight',
			'tongueOut',
			'neutral',
			'happy',
			'angry',
			'sad',
			'relaxed',
			'surprised'
		]
	};

	// Track expression values
	let expressionValues = $state<Record<string, number>>({});

	// Use stored expressions (persists across navigation)
	let availableExpressions = $derived(vrmStore.availableExpressions);

	// Filter categories to only show available expressions
	function getAvailableInCategory(category: string[]): string[] {
		return category.filter((name) => availableExpressions.includes(name));
	}

	// Held through the manual layer so the mood, blink, and lip-sync layers
	// don't overwrite it on the next frame. Zero hands it back to them.
	function setExpression(name: string, value: number) {
		expressionValues[name] = value;
		if (value > 0) vrmStore.manualExpressions.set(name, value);
		else vrmStore.manualExpressions.delete(name);
		vrmStore.vrm?.expressionManager?.setValue(name, value);
	}

	function resetAll() {
		for (const name of availableExpressions) setExpression(name, 0);
		// A restored temp model can leave names the current one doesn't have
		vrmStore.manualExpressions.clear();
	}

	function runQuickTest(test: QuickTest, ms: number) {
		const face = quickTestFace(test, availableExpressions);
		for (const [name, value] of Object.entries(face)) setExpression(name, value);
		setTimeout(() => {
			for (const name of Object.keys(face)) setExpression(name, 0);
		}, ms);
	}

	const quickTests: { test: QuickTest; label: string; ms: number }[] = [
		{ test: 'blink', label: m.app_set_dev_test_blink(), ms: 150 },
		{ test: 'smile', label: m.app_set_dev_test_smile(), ms: 1000 },
		{ test: 'surprised', label: m.app_set_dev_test_surprised(), ms: 1000 },
		{ test: 'sad', label: m.app_set_dev_test_sad(), ms: 1000 },
		{ test: 'mouthOpen', label: m.app_set_dev_test_mouth_open(), ms: 500 }
	];

	// ── Temporary VRM Upload ──
	let tempModelName = $state('');

	// If parsing the temporary model fails, restore the original avatar so the
	// expression list and viewport do not stay empty/corrupted.
	$effect(() => {
		if (vrmGalleryStore.tempModelLoadError) {
			vrmStore.restoreOriginalModel();
			tempModelName = '';
		}
	});

	function handleTempModelSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file || !/\.vrm$/i.test(file.name)) return;

		tempModelName = file.name;
		try {
			vrmStore.loadTempModel(file);
		} catch (err) {
			console.error('Failed to load temp model:', err);
			tempModelName = '';
		}
		input.value = ''; // reset so same file can be selected again
	}

	function restoreOriginalModel() {
		vrmStore.restoreOriginalModel();
		tempModelName = '';
	}

	// Restore original avatar when leaving the developer page
	onDestroy(() => {
		resetAll();
		vrmStore.restoreOriginalModel();
	});

	// Clear all VRM storage (IndexedDB)
	let clearingStorage = $state(false);
	async function clearVrmStorage() {
		if (profilesEnabled) return goto('/app/settings/data');
		clearingStorage = true;
		try {
			const vrmStorage = localforage.createInstance({ ...STORAGE_INVENTORY.localforage.vrm });
			await clearLookFiles(STORAGE_INVENTORY);
			await vrmStorage.clear();
			// Reload to reset state
			window.location.reload();
		} catch (e) {
			console.error('Failed to clear VRM storage:', e);
		}
		clearingStorage = false;
	}

	// Trigger a test event
	async function triggerEvent(event: typeof testEvents[0]) {
		debugEventsStore.trigger(event);
		// Navigate to home to show the event
		await goto(localPath('app'));
	}

	// Clear all character data
	async function clearCharacterData() {
		if (profilesEnabled) return goto('/app/settings/data');
		try {
			indexedDB.deleteDatabase(STORAGE_INVENTORY.indexedDb);
			window.location.reload();
		} catch (e) {
			console.error('Failed to clear character data:', e);
		}
	}
</script>

<div class="developer-settings">
	<div class="page-header">
		<div>
			<h2>{m.app_set_dev_title()}</h2>
			<p >{m.app_set_dev_desc()}</p>
		</div>
	</div>

	<div class="dev-layout">
		<!-- Viewport -->
		<div class="viewport-container">
			<div class="viewport">
				<VrmScene centered />
			</div>
			<div class="viewport-controls">
				<button class="btn btn-sm btn-secondary" onclick={resetAll} title={m.app_set_dev_reset_expressions()}>
					<Icon name="refresh-cw" size={16} />
					{m.app_set_reset()}
				</button>
			</div>
		</div>

		<!-- Controls Panel -->
		<div class="controls-panel">
			<!-- Temporary VRM Model Upload -->
			<section class="section">
				<h3>{m.app_set_dev_temp_model()}</h3>
				<p class="hint">
					{m.app_set_dev_temp_hint_1()} <strong>{m.app_set_dev_temp_hint_strong()}</strong>{m.app_set_dev_temp_hint_2()}
				</p>
				{#if vrmGalleryStore.tempModelActive}
					<div class="temp-model-info">
						<span class="temp-model-name">{tempModelName || m.app_set_dev_temporary_model()}</span>
						<button
							class="btn btn-sm btn-secondary"
							onclick={restoreOriginalModel}
							disabled={vrmGalleryStore.tempModelLoading}
						>
							<Icon name="rotate-ccw" size={14} />
							{m.app_set_dev_restore_original()}
						</button>
					</div>
				{:else}
					<label class="btn btn-sm btn-primary" class:disabled={vrmGalleryStore.tempModelLoading}>
						<Icon name="upload" size={14} />
						{vrmGalleryStore.tempModelLoading ? m.app_set_dev_loading() : m.app_set_dev_upload_vrm()}
						<input
							type="file"
							accept=".vrm,.VRM"
							onchange={handleTempModelSelect}
							disabled={vrmGalleryStore.tempModelLoading}
							class="sr-only"
						/>
					</label>
				{/if}
			</section>

			<!-- Animation Selection -->
		<section class="section">
			<h3>{m.app_set_dev_animation()}</h3>
			<p class="hint">{m.app_set_dev_animation_hint()}</p>
			<div class="animation-select">
				<Select label={m.app_set_dev_animation()} value={vrmStore.currentAnimation || 'none'} onchange={(value) => vrmStore.setCurrentAnimation(value === 'none' ? null : value)} options={[{ value: 'none', label: m.app_set_dev_none_idle() }, ...vrmStore.availableAnimations.map(anim => ({ value: anim.url, label: anim.name }))]} />
			</div>
		</section>

		<!-- Material Debug -->
		<section class="section">
			<h3>{m.app_set_dev_material_debug()}</h3>
			<p class="hint">{m.app_set_dev_material_hint()}</p>
			<div class="animation-select">
				<Select label={m.app_set_dev_material_debug()} value={currentDebugMode} onchange={setMaterialDebugMode} options={materialDebugModes.map(mode => ({ value: mode.id, label: mode.name }))} />
			</div>
		</section>

		<!-- Quick Actions -->
		<section class="section">
			<h3>{m.app_set_dev_quick_tests()}</h3>
			<div class="quick-actions">
				{#each quickTests as { test, label, ms }}
					<button class="btn btn-sm btn-secondary" onclick={() => runQuickTest(test, ms)}
						disabled={!Object.keys(quickTestFace(test, availableExpressions)).length}>{label}</button>
				{/each}
				<button class="btn btn-sm btn-danger" onclick={resetAll}>{m.app_set_dev_reset_all()}</button>
			</div>
		</section>

		<!-- Events Debug -->
		<section class="section">
			<h3>{m.app_set_dev_event_system()}</h3>
			<p class="hint">{m.app_set_dev_event_hint()}</p>
			<div class="event-buttons">
				{#each testEvents as event}
					<button class="btn btn-sm btn-secondary" onclick={() => triggerEvent(event)}>
						<Icon name={event.type === 'milestone' ? 'sparkles' : event.type === 'anniversary' ? 'calendar' : event.type === 'conditional' ? 'heart' : 'shuffle'} size={14} />
						{event.name}
					</button>
				{/each}
			</div>
		</section>

		<!-- Storage -->
		<section class="section">
			<h3>{m.app_set_dev_storage()}</h3>
			{#if profilesEnabled}
				<a class="btn btn-secondary" href="/app/settings/data">{m.app_set_data_settings()}</a>
			{:else}
			<p class="hint">{m.app_set_dev_storage_hint()}</p>
			<div class="quick-actions">
				<button class="btn btn-sm btn-danger" onclick={clearVrmStorage} disabled={clearingStorage}>
					{clearingStorage ? m.app_set_dev_clearing() : m.app_set_dev_clear_vrm()}
				</button>
				<button class="btn btn-sm btn-danger" onclick={clearCharacterData}>
					{m.app_set_dev_reset_character()}
				</button>
			</div>
			{/if}
		</section>

		<!-- Available Expressions Info -->
		<section class="section">
			<h3>{m.app_set_dev_available_expressions({ count: availableExpressions.length })}</h3>
			<p class="hint">{m.app_set_dev_supports_expressions()}</p>
			<div class="expression-tags">
				{#each availableExpressions as expr}
					<span class="tag">{expr}</span>
				{/each}
			</div>
		</section>

		<!-- Expression Sliders by Category -->
		{#each Object.entries(expressionCategories) as [category, expressions]}
			{@const available = getAvailableInCategory(expressions)}
			{#if available.length > 0}
				<section class="section">
					<h3>{devCategoryLabel(category)}</h3>
					<div class="sliders">
						{#each available as expr}
							<div class="slider-row">
								<label for={expr}>{expr}</label>
								<input
									type="range" use:rangeProgress={expressionValues[expr] || 0} class="settings-range"
									id={expr}
									min="0"
									max="1"
									step="0.01"
									value={expressionValues[expr] || 0}
									oninput={(e) => setExpression(expr, parseFloat(e.currentTarget.value))}
								/>
								<span class="value">{(expressionValues[expr] || 0).toFixed(2)}</span>
							</div>
						{/each}
					</div>
				</section>
			{/if}
		{/each}
		</div>
	</div>
</div>

<style>
	.developer-settings {
		max-width: 1400px;
		height: 100%;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	.dev-layout {
		display: grid;
		grid-template-columns: minmax(260px, 0.8fr) minmax(0, 1fr);
		gap: 1.5rem;
		flex: 1;
		min-height: 0;
		overflow: hidden;
	}

	.viewport-container {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.viewport {
		flex: 1;
		min-height: 400px;
		background: var(--bg-secondary);
		border-radius: var(--radius-lg);
		overflow: hidden;
		box-shadow: var(--shadow-sm);
	}

	.viewport-controls {
		display: flex;
		gap: 0.5rem;
	}

	.controls-panel {
		min-width: 0;
		overflow-y: auto;
		min-height: 0;
		padding-right: 0.5rem;
		padding-bottom: 1rem;
	}

	.section {
		margin-bottom: 1.25rem;
		padding: 1.25rem;
		background: var(--bg-primary);
		border-radius: var(--radius-lg);
		box-shadow: var(--shadow-sm);
	}

	.section h3 {
		margin: 0 0 0.75rem;
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.hint {
		margin: 0 0 0.75rem;
		font-size: 0.875rem;
		color: var(--text-tertiary);
	}

	.quick-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.temp-model-info {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.5rem 0.75rem;
		background: var(--bg-tertiary);
		border-radius: var(--radius-lg);
	}

	.temp-model-name {
		font-size: 0.875rem;
		color: var(--text-secondary);
		word-break: break-all;
	}

	.event-buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.expression-tags {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
	}

	.tag {
		padding: 0.3rem 0.6rem;
		background: var(--bg-tertiary);
		border-radius: var(--radius-sm);
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-secondary);
	}

	.sliders {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.slider-row {
		display: grid;
		grid-template-columns: 180px 1fr 50px;
		align-items: center;
		gap: 1rem;
	}

	.slider-row label {
		font-size: 0.8125rem;
		font-family: var(--font-mono);
		color: var(--text-secondary);
	}

	.slider-row .value {
		font-size: 0.75rem;
		font-family: var(--font-mono);
		color: var(--text-tertiary);
		text-align: right;
	}

	@media (max-width: 900px) {
		.dev-layout {
			grid-template-columns: minmax(0, 1fr);
			overflow-y: auto;
		}

		.controls-panel { overflow-y: visible; }

		.viewport {
			min-height: 300px;
			max-height: 350px;
		}
	}

	@media (max-width: 640px) {

		.viewport {
			min-height: 240px;
			max-height: 280px;
		}

		.section {
			padding: 1rem;
			margin-bottom: 1rem;
		}

		.section h3 {
			font-size: 0.9rem;
			margin-bottom: 0.75rem;
		}

		.hint {
			font-size: 0.8125rem;
			margin-bottom: 0.625rem;
		}

		.quick-actions {
			gap: 0.375rem;
		}

		.event-buttons {
			gap: 0.375rem;
		}

		.expression-tags {
			gap: 0.25rem;
		}

		.tag {
			padding: 0.1875rem 0.375rem;
			font-size: 0.6875rem;
		}

		.slider-row {
			grid-template-columns: 1fr 50px;
		}

		.slider-row label {
			grid-column: 1 / -1;
			margin-bottom: -0.5rem;
			font-size: 0.75rem;
		}

		.slider-row .value {
			font-size: 0.6875rem;
		}
	}

	@media (max-width: 400px) {
		.viewport {
			min-height: 200px;
			max-height: 240px;
		}

	}
</style>
