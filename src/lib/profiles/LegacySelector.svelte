<script lang="ts">
	import Select from '$lib/components/ui/Select.svelte';
	import { m } from '$lib/paraglide/messages';

	let { names, value = $bindable() }: { names: string[]; value?: number } = $props();
</script>

{#if names.length > 1}
	<div class="member">
		<span>{m.app_profile_old_persona()}</span>
		<Select label={m.app_profile_old_persona()} value={String(value ?? 0)}
			onchange={next => value = Number(next)}
			options={names.map((name, i) => ({ value: String(i), label: (i + 1) + '. ' + name }))} />
	</div>
{/if}

<style>
	.member { display: grid; gap: 6px; min-width: 0; font-size: 13px; text-align: start; color: var(--text-secondary); }
</style>
