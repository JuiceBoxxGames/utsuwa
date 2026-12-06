<script lang="ts">
	import { Button } from '$lib/components/ui';
	import { parseResponse, extractPotentialFacts } from '$lib/ai/response-parser';
	import { characterStore } from '$lib/stores/character.svelte';
	import { m } from '$lib/paraglide/messages';

	let message = $state(m.app_mem_sample_message());
	const firstSample = `${m.app_mem_sample_preamble()}\n\`\`\`json\n{"mood_change":{"emotion":"happy","intensity_delta":5},"new_memory":"${m.app_mem_sample_new_memory()}"}\n\`\`\``;
	let response = $state(firstSample);
	let result = $state('');
	const samples = [
		{ label: m.app_mem_sample_memory_mood(), text: firstSample },
		{ label: m.app_mem_sample_plain(), text: m.app_mem_sample_plain_text() },
		{ label: m.app_mem_sample_malformed(), text: `${m.app_mem_sample_hello()}\n\`\`\`json\n{"mood_change":\n\`\`\`` }
	];
	function parse() {
		try {
			const parsed = parseResponse(response, characterStore.name);
			result = JSON.stringify(
				{ ...parsed, potentialFacts: extractPotentialFacts(parsed.dialogue, message) },
				null,
				2
			);
		} catch {
			result = m.app_mem_parse_error();
		}
	}
</script>

<p class="hint">
	{m.app_mem_parser_hint()}
</p>
<div class="samples">
	{#each samples as sample}<Button
			variant="secondary"
			size="sm"
			onclick={() => {
				response = sample.text;
				result = '';
			}}>{sample.label}</Button
		>{/each}
</div>
<label
	>{m.app_mem_user_message()}<textarea class="settings-field" bind:value={message} maxlength={2000} rows={2}
	></textarea></label
>
<label
	>{m.app_mem_raw_response()}<textarea
		class="settings-field"
		bind:value={response}
		maxlength={20000}
		rows={7}></textarea></label
>
<Button onclick={parse}>{m.app_mem_parse_sample()}</Button>
{#if result}<pre aria-label={m.app_mem_parser_result()}>{result}</pre>{/if}

<style>
	.hint {
		color: var(--text-secondary);
		font-size: 0.875rem;
	}
	.samples {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 1rem 0;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin: 1rem 0;
		font-size: 0.875rem;
	}
	pre {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		padding: 1rem;
		border-radius: var(--radius-lg);
		background: var(--bg-secondary);
		font-size: 0.8125rem;
	}
</style>
