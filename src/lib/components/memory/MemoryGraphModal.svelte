<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { Icon } from '$lib/components/ui';
	import type { FactCategory } from '$lib/types/memory';
	import { m } from '$lib/paraglide/messages';
	import MemoryGraph from './MemoryGraph.svelte';
	let {
		open = $bindable(false),
		selectedId = $bindable(null),
		categories = $bindable<FactCategory[]>(['user', 'relationship', 'shared_experience']),
		onInspect,
		onOpenFacts
	}: {
		open?: boolean;
		selectedId?: number | null;
		categories?: FactCategory[];
		onInspect: (id: number) => void;
		onOpenFacts: () => void;
	} = $props();
</script>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Content class="expanded-memory-graph">
			<header>
				<div>
					<Dialog.Title class="expanded-memory-title">{m.app_mem_graph_title()}</Dialog.Title>
					<Dialog.Description class="expanded-memory-description"
						>{m.app_mem_graph_modal_desc()}</Dialog.Description
					>
				</div>
				<Dialog.Close class="btn btn-ghost btn-icon" aria-label={m.app_mem_collapse_graph()}
					><Icon name="x" size={20} /></Dialog.Close
				>
			</header>
			<div class="graph-content">
				<MemoryGraph bind:selectedId bind:categories {onInspect} {onOpenFacts} expanded />
			</div>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>

<style>
	:global(.expanded-memory-graph) {
		position: fixed;
		inset: 0;
		z-index: 1000;
		display: flex;
		flex-direction: column;
		padding: max(1rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right))
			max(1rem, env(safe-area-inset-bottom)) max(1rem, env(safe-area-inset-left));
		background: var(--bg-page);
		outline: none;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		margin-bottom: 1rem;
	}
	:global(.expanded-memory-title) {
		margin: 0;
		font-size: 1.125rem;
		font-weight: 600;
	}
	:global(.expanded-memory-description) {
		margin: 0.25rem 0 0;
		font-size: 0.8125rem;
		color: var(--text-secondary);
	}
	.graph-content {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
	}
</style>
