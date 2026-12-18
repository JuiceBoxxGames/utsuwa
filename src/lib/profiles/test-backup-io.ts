// Development browser fixtures have no native filesystem. Exercise the same
// streaming protocol in a disposable origin. Never used as a desktop fallback.
import Dexie from 'dexie';
import type { BackupIO } from './backup-io';

const storage = new Dexie('profile-backup-test');
storage.version(1).stores({ parts: '', complete: '' });
const parts = storage.table<Uint8Array, [string, number]>('parts');
const complete = storage.table<boolean, string>('complete');

export const testIO: BackupIO = {
	async write(id, part, data) {
		if (data.length > 1024 * 1024) throw new Error('Oversized recovery part');
		await parts.add(data, [id, part]);
	},
	async read(id, part) {
		const bytes = await parts.get([id, part]);
		if (!bytes) throw new Error('Missing part');
		return bytes;
	},
	async list() { return complete.toCollection().primaryKeys(); },
	async finish(id) { await complete.add(true, id); },
	async remove(id, pending) {
		if (pending && await complete.get(id)) return;
		await parts.where(':id').between([id, 0], [id, Infinity]).delete();
		await complete.delete(id);
	}
};
