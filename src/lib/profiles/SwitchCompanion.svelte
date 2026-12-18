<script lang="ts">
	import { Popover } from 'bits-ui';
	import { m } from '$lib/paraglide/messages';
	import Icon from '$lib/components/ui/Icon.svelte';
	import ProfilePortrait from './ProfilePortrait.svelte';
	import { profileManager, profileError } from './manager.svelte';

	let { overlay = false }: { overlay?: boolean } = $props();
	let error = $state('');
	let open = $state(false);
	let trigger = $state<HTMLButtonElement | null>(null);
	let restoreFocus = false;
	async function activate(id: string) {
		if (profileManager.active.id === id) { open = false; return; }
		error = '';
		try { await profileManager.change({ type: 'activate', id }); }
		catch (e) { error = profileError(e); }
	}
</script>

{#if profileManager.visible.length > 1}
	<Popover.Root bind:open={() => open, value => { open = value; error = ''; }}>
		<Popover.Trigger bind:ref={trigger} class={'btn btn-secondary profile-trigger' + (overlay ? ' in-overlay' : '')}
			aria-label={m.app_profile_picker({ name: profileManager.active.name })}>
			<ProfilePortrait profile={profileManager.active} active size={22} />
			<bdi>{profileManager.active.name}</bdi>
			<Icon name="chevron-down" size={13} />
		</Popover.Trigger>
		<Popover.Portal>
			<Popover.Content class="ui-dialog profile-menu" side="bottom" align={overlay ? 'start' : 'end'}
				sideOffset={8} collisionPadding={12} aria-label={m.app_profile_title()}
				onEscapeKeydown={() => restoreFocus = true}
				onCloseAutoFocus={event => {
					if (restoreFocus) {
						event.preventDefault();
						trigger?.focus({ preventScroll: true });
						restoreFocus = false;
					}
				}}>
				{#each profileManager.visible as profile (profile.id)}
					{@const active = profile.id === profileManager.active.id}
					<button class="btn btn-ghost choice" aria-pressed={active} onclick={() => activate(profile.id)}>
						<ProfilePortrait {profile} {active} size={28} />
						<bdi>{profile.name}</bdi>
						{#if active}<Icon name="check" size={15} />{/if}
					</button>
				{/each}
				{#if error}<p role="alert">{error}</p>{/if}
			</Popover.Content>
		</Popover.Portal>
	</Popover.Root>
{/if}

<style>
	:global(.profile-trigger.btn) { padding: 4px 8px 4px 5px; gap: 7px; min-width: 0; max-width: 190px; }
	:global(.profile-trigger.in-overlay) { position: fixed; top: 14px; left: 14px; z-index: 50; max-width: calc(100vw - 80px); }
	bdi { min-width: 0; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
	:global(html:has(.app, .overlay-app) .ui-dialog.profile-menu) {
		display: grid; gap: 2px; padding: 6px; z-index: 1400; border-radius: var(--radius-panel);
		position: relative; inset: auto; transform: none;
		width: min(240px, calc(100vw - 24px)); max-height: min(380px, var(--bits-popover-content-available-height));
	}
	.choice.btn { justify-content: start; gap: 10px; padding: 6px 8px; height: auto; min-height: 40px; min-width: 0; }
	.choice bdi { text-align: start; flex: 1; overflow-wrap: anywhere; white-space: normal; }
	.choice[aria-pressed=true] { background: var(--control-bg); }
	p { padding: 8px; font-size: 13px; color: var(--color-error-text); max-width: 100%; white-space: normal; }
	@media (max-width: 540px) {
		:global(.profile-trigger.btn:not(.in-overlay)) {
			position: fixed;
			top: calc(1rem + 52px);
			left: 1rem;
			max-width: min(190px, calc(100vw - 96px));
		}
	}
</style>
