<script lang="ts">
	import SttSettings from '$lib/components/settings/SttSettings.svelte';
	import { m } from '$lib/paraglide/messages';
	import '../settings-page.css';
</script>

<div class="page">
	<header class="page-header">
		<h2>{m.app_set_voice_input()}</h2>
		<p>{m.app_set_voice_input_desc()}</p>
	</header>

	<SttSettings />
</div>
