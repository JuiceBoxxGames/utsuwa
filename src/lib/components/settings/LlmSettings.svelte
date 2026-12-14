<script lang="ts">
	import { rangeProgress } from '$lib/utils/range-progress';
	import Switch from '$lib/components/ui/Switch.svelte';
	import { settingsStore } from '$lib/stores/settings.svelte';
	import { getLLMProvider } from '$lib/services/providers/registry';
	import type { VisionSource } from '$lib/services/providers/vision';
	import { Icon, ProviderDropdown, ModelDropdown, ContextSizeSlider } from '$lib/components/ui';
	import { DOCS_URL } from '$lib/config/site';
	import { isTauri } from '$lib/services/platform';
	import type { LlmSettingsState } from '$lib/stores/ai-services-settings.svelte';
	import { m } from '$lib/paraglide/messages';
	import SettingsSection from './SettingsSection.svelte';

	let { state }: { state: LlmSettingsState } = $props();

	// The same fields serve the chat model and the separate vision model
	const vision = $derived(state.moduleId === 'vision');
	const idp = $derived(vision ? 'vision' : 'llm');
	const title = $derived(vision ? m.app_set_vision() : m.app_set_chat_llm());
	const switchLabel = $derived(vision ? m.app_set_separate_vision() : m.app_set_chat_llm());

	const LOCAL_LLM_DOCS_URL = `${DOCS_URL}/guides/local-llm-setup#allowing-utsuwa-to-reach-ollama`;

	function openLocalLlmDocs(e: MouseEvent) {
		if (isTauri()) {
			e.preventDefault();
			import('@tauri-apps/plugin-opener').then(({ openUrl }) => openUrl(LOCAL_LLM_DOCS_URL));
		}
	}

	function handleContextSizeChange(value: number | undefined) {
		state.handleLLMNumberSetting('contextSize', value);
	}

	function visionNote(capable: boolean, source: VisionSource, providerName = 'the provider') {
		if (source === 'you') return m.app_set_vision_note_you();
		if (source === 'provider') return m.app_set_vision_note_provider({ provider: providerName });
		return capable
			? m.app_set_vision_note_guessed_off()
			: m.app_set_vision_note_guessed_on();
	}
</script>

{#snippet troubleHelp()}
	<p class="hint">
		{m.app_onb_trouble_prefix} <a
			href={LOCAL_LLM_DOCS_URL}
			target="_blank"
			rel="noopener"
			onclick={openLocalLlmDocs}>{m.app_onb_trouble_link()}</a
		>
	</p>
{/snippet}

<SettingsSection
	{title}
	description={vision ? m.app_set_vision_desc() : undefined}
>
	{#snippet actions()}<Switch checked={state.isLLMEnabled} onchange={state.toggleLLM} label={switchLabel} />{/snippet}
	<div class="ai-fields">
		{#if state.isLLMEnabled}
				<div class="ai-field">
					<span class="settings-label">{m.app_set_provider()}</span>
					<ProviderDropdown
						type="llm"
						value={state.activeProvider}
						onSelect={state.handleLLMProviderChange}
						placeholder={vision ? m.app_set_select_vision_provider() : m.app_onb_select_llm()}
					/>
				</div>

				{#if state.activeProvider}
					{@const provider = getLLMProvider(state.activeProvider)}

					{#if provider?.requiresApiKey || provider?.custom}
						<div class="ai-field">
							<label class="settings-label" for="{idp}-api-key">{provider?.custom ? m.app_set_api_key_optional() : m.app_set_api_key()}</label>
							<input
								id="{idp}-api-key"
								type="password"
								class="settings-field"
								class:error={state.llmFetchError}
								placeholder={provider?.custom ? m.app_set_api_key_optional_field() : m.app_set_api_key_field()} aria-label={provider?.custom ? m.app_set_api_key_optional_field() : m.app_set_api_key_field()}
							value={settingsStore.getProviderConfig(provider.id).apiKey ?? ''}
							oninput={(e) => state.handleApiKeyChange(provider.id, e.currentTarget.value)}
							onblur={provider?.custom ? undefined : state.handleLLMApiKeyBlur}
						/>
					</div>
				{/if}

				{#if provider?.isLocal || provider?.custom}
					<div class="ai-field">
							<label class="settings-label" for="{idp}-base-url">{m.app_set_base_url()}</label>
							<input
								id="{idp}-base-url"
								type="text"
								class="settings-field"
								placeholder={provider.custom
									? m.app_onb_base_url_placeholder()
									: provider.defaultBaseUrl || 'http://localhost:11434/v1/'}
							value={settingsStore.getProviderConfig(provider.id).baseUrl ?? ''}
							oninput={(e) => state.handleLLMBaseUrlChange(provider.id, e.currentTarget.value)}
							onblur={provider.custom ? undefined : () => state.debouncedFetchLLMModels()}
						/>
						{#if state.llmFetchError}
							<p class="hint error">
								<Icon name="alert-circle" size={14} />
								{state.llmFetchError}
							</p>
							{@render troubleHelp()}
						{/if}
						{#if provider?.isLocal && !state.llmFetchError}
							{@render troubleHelp()}
						{/if}
					</div>
				{/if}

				{#if provider?.custom}
					{@const customConfig = settingsStore.getProviderConfig(provider.id)}
						<div class="ai-field">
							<label class="settings-label" for="{idp}-custom-model">{m.app_set_model()}</label>
							<input
								id="{idp}-custom-model"
								type="text"
								class="settings-field"
								placeholder={m.app_onb_model_placeholder()} aria-label={m.app_onb_model_placeholder()}
								value={state.activeModel ?? ''}
								oninput={(e) => state.handleLLMModelChange(e.currentTarget.value.trim())}
							/>
							{#if customConfig.baseUrl}
								<ModelDropdown
									models={state.llmModels}
									value={state.activeModel}
									onSelect={state.handleLLMModelChange}
									placeholder={m.app_onb_pick_model()}
									isLoading={state.llmIsLoading}
									onRefresh={state.refreshLLMModels}
									disabled={false}
								/>
							{:else}
								<p class="hint">{m.app_onb_enter_base_url()}</p>
							{/if}
						</div>

						{#if !vision}
						<details class="llm-advanced-params">
							<summary>{m.app_set_advanced_parameters()}</summary>
							<div class="llm-param-grid">
								<div class="llm-param-row">
									<label class="llm-param-label" for="llm-temperature">
										{m.app_set_temperature()}
										<span class="llm-param-value">{state.consciousnessSettings.temperature.toFixed(2)}</span>
									</label>
									<input
										id="llm-temperature"
										type="range" use:rangeProgress={state.consciousnessSettings.temperature}
										class="settings-range"
										min="0"
										max="2"
										step="0.05"
										value={state.consciousnessSettings.temperature}
										oninput={(e) => state.handleLLMNumberSetting('temperature', Number(e.currentTarget.value))}
									/>
									<p class="hint">{m.app_set_temperature_hint()}</p>
								</div>

								<div class="llm-param-row">
									<label class="llm-param-label" for="llm-top-p">
										{m.app_set_top_p()}
										<span class="llm-param-value">{state.consciousnessSettings.topP.toFixed(2)}</span>
									</label>
									<input
										id="llm-top-p"
										type="range" use:rangeProgress={state.consciousnessSettings.topP}
										class="settings-range"
										min="0"
										max="1"
										step="0.05"
										value={state.consciousnessSettings.topP}
										oninput={(e) => state.handleLLMNumberSetting('topP', Number(e.currentTarget.value))}
									/>
									<p class="hint">{m.app_set_top_p_hint()}</p>
								</div>

								<div class="llm-param-row">
									<label class="llm-param-label" for="llm-max-tokens">
										{m.app_set_max_tokens()}
										<span class="llm-param-value">{state.consciousnessSettings.maxTokens ?? m.app_set_default()}</span>
									</label>
									<input
										id="llm-max-tokens"
										type="number"
										class="settings-field"
										min="1"
										step="1"
										placeholder={m.app_set_unlimited()} aria-label={m.app_set_unlimited()}
										value={state.consciousnessSettings.maxTokens ?? ''}
										oninput={(e) => {
											const val = e.currentTarget.value;
											state.handleLLMNumberSetting('maxTokens', val ? parseInt(val, 10) : undefined);
										}}
									/>
									<p class="hint">{m.app_set_max_tokens_hint()}</p>
								</div>

								<div class="llm-param-row">
									<label class="llm-param-label" for="llm-presence-penalty">
										{m.app_set_presence_penalty()}
										<span class="llm-param-value">{state.consciousnessSettings.presencePenalty.toFixed(1)}</span>
									</label>
									<input
										id="llm-presence-penalty"
										type="range" use:rangeProgress={state.consciousnessSettings.presencePenalty}
										class="settings-range"
										min="-2"
										max="2"
										step="0.1"
										value={state.consciousnessSettings.presencePenalty}
										oninput={(e) => state.handleLLMNumberSetting('presencePenalty', Number(e.currentTarget.value))}
									/>
									<p class="hint">{m.app_set_presence_penalty_hint()}</p>
								</div>

								<div class="llm-param-row">
									<label class="llm-param-label" for="llm-frequency-penalty">
										{m.app_set_frequency_penalty()}
										<span class="llm-param-value">{state.consciousnessSettings.frequencyPenalty.toFixed(1)}</span>
									</label>
									<input
										id="llm-frequency-penalty"
										type="range" use:rangeProgress={state.consciousnessSettings.frequencyPenalty}
										class="settings-range"
										min="-2"
										max="2"
										step="0.1"
										value={state.consciousnessSettings.frequencyPenalty}
										oninput={(e) => state.handleLLMNumberSetting('frequencyPenalty', Number(e.currentTarget.value))}
									/>
									<p class="hint">{m.app_set_frequency_penalty_hint()}</p>
								</div>
							</div>
						</details>
						{/if}
				{:else}
					<div class="ai-field">
						<span class="settings-label">{m.app_set_model()}</span>
						<ModelDropdown
							models={state.llmModels}
							value={state.activeModel}
							onSelect={state.handleLLMModelChange}
							placeholder={m.app_onb_select_model()}
							isLoading={state.llmIsLoading}
							onRefresh={state.llmHasApiKey ? state.refreshLLMModels : undefined}
							disabled={!state.llmHasApiKey}
							disabledMessage={m.app_onb_enter_key_first()}
						/>
					</div>
				{/if}

				{#if state.activeModel}
					{@const model = state.activeModel}
					{@const sight = settingsStore.resolveModelVision(state.activeProvider, model)}
					<div class="setting-row">
						<div class="setting-info">
							<span class="setting-label">{m.app_set_can_see_images()}</span>
							<span class="setting-desc">{visionNote(sight.capable, sight.source, provider?.name)}</span>
						</div>
						<Switch
							id="{idp}-sees-images"
							label={m.app_set_this_model_sees_images()}
							checked={sight.capable}
							onchange={(on) => settingsStore.setVisionOverride(state.activeProvider, model, on)}
						/>
					</div>
				{/if}

				{#if !vision}
					<ContextSizeSlider
						contextSize={state.consciousnessSettings.contextSize}
						onChange={handleContextSizeChange}
						id="llm-context-size-toggle"
					/>
				{/if}
			{/if}
		{:else}
			<p class="hint">
				{vision
					? m.app_set_vision_off_hint()
					: m.app_set_turn_on_chat_hint()}
			</p>
		{/if}
	</div>
</SettingsSection>

<style>
	.hint.error {
		display: flex;
		align-items: flex-start;
		gap: 6px;
	}

	.hint.error {
		color: var(--color-error);
	}

	.hint :global(svg) {
		flex-shrink: 0;
		margin-top: 2px;
	}

	.hint a {
		color: inherit;
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.hint a:hover {
		color: var(--text-primary);
	}

	.llm-advanced-params {
		border-radius: var(--radius-lg);
		padding: 12px 16px;
		background: var(--bg-secondary);
	}

	.llm-advanced-params summary {
		font-size: 14px;
		font-weight: 500;
		color: var(--text-primary);
		cursor: pointer;
		user-select: none;
	}

	.llm-param-grid {
		margin-top: 12px;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 16px;
	}

	.llm-param-row {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.llm-param-label {
		display: flex;
		justify-content: space-between;
		align-items: center;
		font-size: 14px;
		font-weight: 500;
		color: var(--text-primary);
	}

	.llm-param-value {
		font-size: 13px;
		color: var(--text-secondary);
		font-variant-numeric: tabular-nums;
	}

	@media (max-width: 640px) {
		.llm-advanced-params {
			padding: 12px;
		}
	}
</style>
