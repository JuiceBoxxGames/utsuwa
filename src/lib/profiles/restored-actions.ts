import type { UtsuwaDatabase } from '$lib/db';
import { STORAGE_INVENTORY, storageFor } from '$lib/db/storage-inventory';
import { ORIGINAL } from './catalog';

// A restored snapshot may predate a real tool action or reminder delivery.
// Keep the original rows for inspection but require an explicit decision in
// the copy before anything can run. A failed write aborts staging.
export async function pauseRestoredActions(db: UtsuwaDatabase, id: string) {
	const target = storageFor(id);
	if (id === ORIGINAL || db.name !== target.indexedDb) throw new Error('Expected a new companion');
	const keys = target.localStorage;
	const raw = localStorage.getItem(keys.mcp);
	if (raw) {
		const servers = JSON.parse(raw);
		if (!Array.isArray(servers)) throw new Error('Unreadable connections');
		if (servers.some(s => s.enabled || s.askBeforeRun === false)) {
			const paused = servers.map(s => ({ ...s, enabled: false, askBeforeRun: true }));
			localStorage.setItem(keys.mcp, JSON.stringify(paused));
		}
	}
	const pending = await db.reminders.where('executed').equals(0).primaryKeys();
	if (pending.length) localStorage.setItem(keys.pausedReminders, JSON.stringify(pending));
	else localStorage.removeItem(keys.pausedReminders);
}

export function pausedReminderIds() {
	const raw = localStorage.getItem(STORAGE_INVENTORY.localStorage.pausedReminders);
	if (!raw) return new Set<number>();
	const ids = JSON.parse(raw);
	if (!Array.isArray(ids) || !ids.every(Number.isSafeInteger)) throw new Error('Unreadable reminder list');
	return new Set<number>(ids);
}

export function releaseReminder(id: number) {
	const ids = pausedReminderIds();
	ids.delete(id);
	const key = STORAGE_INVENTORY.localStorage.pausedReminders;
	if (ids.size) localStorage.setItem(key, JSON.stringify([...ids]));
	else localStorage.removeItem(key);
}
