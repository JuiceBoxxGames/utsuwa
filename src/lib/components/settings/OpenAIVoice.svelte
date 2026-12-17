<script lang="ts">
	import Select from '$lib/components/ui/Select.svelte';
	import { getTTSProvider } from '$lib/services/providers/registry';
	import { supportsOpenAIVoice } from '$lib/services/tts/openai-speech';
	import type { TtsSettingsState } from '$lib/stores/ai-services-settings.svelte';
	import { m } from '$lib/paraglide/messages';
	import { openAISpeechMessage } from './openai-speech-message';

	let { state }: { state: TtsSettingsState } = $props();
	const voices = getTTSProvider('openai-tts')?.voices ?? [];
	const voice = $derived(state.speechSettings.activeVoiceId || 'alloy');
	const message = $derived(openAISpeechMessage(state.openAINotice, voice));
	const options = $derived(voices
		.filter(({ id }) => supportsOpenAIVoice(state.speechSettings.activeModel, id))
		.map(({ id, name }) => ({ value: id, label: name })));
</script>

<div class="ai-field">
	<label for="openai-voice" class="settings-label">{m.app_set_voice()}</label>
	<Select id="openai-voice" label={m.app_set_voice()} value={voice} {options}
		placeholder={m.app_set_openai_choose_voice()}
		onchange={(value) => state.setSpeech('activeVoiceId', value)} />
	{#if message}
		<p role="status">{message}</p>
	{/if}
</div>

<style>
	p {
		color: var(--text-secondary);
		font-size: 0.8125rem;
		line-height: 1.5;
	}
</style>
