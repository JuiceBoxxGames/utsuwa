<script lang="ts">
	import { Select } from 'bits-ui';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import Icon from '$lib/components/ui/Icon.svelte';
	import { m } from '$lib/paraglide/messages';
	import { type Locale, locales, isLocale } from '$lib/paraglide/runtime';
	import { landingLocales } from '$lib/utils/marketing-routes';

	let { locale }: { locale: Locale } = $props();
	const options = locales.map(value => ({ value, label: landingLocales[value].label }));

	function choose(next: string) {
		if (!isLocale(next) || next === locale) return;
		const url = new URL(page.url);
		url.pathname = landingLocales[next].path;
		void goto(url, { noScroll: true, keepFocus: true });
	}
</script>

<Select.Root type="single" value={locale} onValueChange={choose} items={options} allowDeselect={false}>
	<Select.Trigger class="btn btn-ghost language-trigger" aria-label={m.language({}, { locale })}
		title={landingLocales[locale].label} data-value={locale}>
		<Icon name="globe" size={16} />
		<span>{locale.toUpperCase()}</span>
		<Icon name="chevron-down" size={12} />
	</Select.Trigger>
	<Select.Portal>
		<Select.Content class="ui-select-content language-menu" sideOffset={10} align="end" collisionPadding={8}>
			<Select.Viewport>
				{#each options as option}
					<Select.Item class="ui-select-item" value={option.value} label={option.label} data-value={option.value}>
						<span lang={option.value}>{option.label}</span>
						{#if locale === option.value}<Icon name="check" size={16} />{/if}
					</Select.Item>
				{/each}
			</Select.Viewport>
		</Select.Content>
	</Select.Portal>
</Select.Root>

<style>
	:global(.site-header.marketing .header-right .btn.language-trigger) {
		gap: 6px;
		padding-inline: 12px;
		font-size: 13px;
	}
	:global(html .ui-select-content.language-menu) {
		width: 164px;
		border-radius: var(--radius-panel);
	}
	:global(.language-menu .ui-select-item) {
		justify-content: space-between;
		padding-inline: 12px;
		min-height: 40px;
		border-radius: var(--radius-control);
	}
	@media (max-width: 640px) {
		:global(.site-header.marketing .header-right .btn.language-trigger) { padding-inline: 8px; }
		:global(.language-trigger svg:last-child) { display: none; }
	}
</style>
