<script lang="ts">
	import Select from '$lib/components/ui/Select.svelte';
	import { m } from '$lib/paraglide/messages';
	import { isTauri } from '$lib/services/platform';
	import { providerFetch } from '$lib/services/platform/provider-fetch';
	import { loadLokutorVoices, LOKUTOR_VOICES } from '$lib/services/tts/lokutor-api';
	import type { TtsSettingsState } from '$lib/stores/ai-services-settings.svelte';

	let { state: tts }: { state: TtsSettingsState } = $props();
	let voices = $state(LOKUTOR_VOICES);
	const selected = $derived(tts.speechSettings.activeVoiceId || LOKUTOR_VOICES[0].id);

	$effect(() => {
		if (!tts.ttsHasApiKey) return;
		const controller = new AbortController();
		const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
		loadLokutorVoices(providerFetch, signal, isTauri())
			.then((list) => {
				if (!signal.aborted) voices = list;
			})
			.catch(() => {
				// The bundled catalog still works if the public listing is offline.
			});
		return () => controller.abort();
	});
</script>

<div class="ai-field">
	<label for="lokutor-voice" class="settings-label">{m.app_set_voice()}</label>
	<Select id="lokutor-voice" label={m.app_set_voice()} value={selected}
		options={voices.map(({ id, name }) => ({ value: id, label: name + ' · ' + id }))}
		placeholder={m.app_set_voice()}
		onchange={(id) => tts.setSpeech('activeVoiceId', id)} />
	<p>{isTauri() ? m.app_set_lokutor_desktop() : m.app_set_lokutor_web()}</p>
	<p>{m.app_set_lokutor_languages()}</p>
</div>

<style>
	p {
		font-size: 0.8125rem;
		line-height: 1.5;
		color: var(--text-secondary);
	}
</style>
