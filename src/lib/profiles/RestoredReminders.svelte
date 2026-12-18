<script lang="ts">
	import { onMount } from 'svelte';
	import { m } from '$lib/paraglide/messages';
	import { appDateTime } from '$lib/utils/app-format';
	import { db, type DBReminder } from '$lib/db';
	import SettingsSection from '$lib/components/settings/SettingsSection.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import { withProfileWrite } from './session';
	import { pausedReminderIds, releaseReminder } from './restored-actions';

	let reminders = $state.raw<DBReminder[]>([]);
	let error = $state('');
	let busy = $state(false);

	async function refresh() {
		const ids = [...pausedReminderIds()];
		const rows = await db.reminders.bulkGet(ids);
		reminders = rows.filter((r): r is DBReminder => !!r && !r.executed)
			.sort((a, b) => a.triggerAt.getTime() - b.triggerAt.getTime());
	}

	onMount(() => { void refresh().catch(() => { error = m.app_profile_reminder_failed(); }); });

	async function decide(id: number, resume: boolean) {
		if (busy) return;
		busy = true;
		error = '';
		try {
			await withProfileWrite(async () => {
				const row = await db.reminders.get(id);
				if (resume && row && row.triggerAt.getTime() <= Date.now()) {
					error = m.app_profile_past_reminder();
					return;
				}
				if (!resume) await db.reminders.delete(id);
				releaseReminder(id);
			});
		} catch { error = m.app_profile_reminder_failed(); }
		finally {
			await refresh().catch(() => { error = m.app_profile_reminder_failed(); });
			busy = false;
		}
	}
</script>

{#if reminders.length || error}
	<SettingsSection title={m.app_profile_paused_reminders()} description={m.app_profile_paused_detail()}>
		{#if error}<p role="alert" class="setting-desc">{error}</p>{/if}
		{#each reminders as reminder (reminder.id)}
			<div class="setting-row">
				<div class="setting-info">
					<bdi class="setting-label">{reminder.content}</bdi>
					<span class="setting-desc">{appDateTime(reminder.triggerAt)}</span>
				</div>
				<div class="actions">
					{#if reminder.triggerAt.getTime() > Date.now()}
						<Button disabled={busy} variant="secondary" onclick={() => decide(reminder.id!, true)}>{m.app_profile_resume_reminder()}</Button>
					{/if}
					<Button disabled={busy} variant="ghost" onclick={() => decide(reminder.id!, false)}>{m.app_set_delete()}</Button>
				</div>
			</div>
		{/each}
	</SettingsSection>
{/if}

<style>
	.actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: end; }
	bdi { overflow-wrap: anywhere; white-space: pre-wrap; }
</style>
