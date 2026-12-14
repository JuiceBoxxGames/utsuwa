<script lang="ts">
	import { createTtsSettingsState } from '$lib/stores/ai-services-settings.svelte';
	import TtsSettings from '$lib/components/settings/TtsSettings.svelte';
	import { m } from '$lib/paraglide/messages';
	import '../settings-page.css';

	const state = createTtsSettingsState();
</script>

<div class="page">
	<header class="page-header">
		<h2>{m.app_set_tts_title()}</h2>
		<p>{m.app_set_tts_desc()}</p>
	</header>

	<TtsSettings {state} />
</div>
