import { invoke } from '@tauri-apps/api/core';
import { testWindows } from './runtime';

export interface BackupIO {
	write(id: string, part: number, bytes: Uint8Array): Promise<void>;
	read(id: string, part: number, pending: boolean): Promise<Uint8Array>;
	finish(id: string): Promise<void>;
	list(): Promise<string[]>;
	remove(id: string, pending: boolean): Promise<void>;
}

const native: BackupIO = {
	write: (id, part, bytes) => invoke('profile_backup_write', bytes, {
		headers: { 'x-backup-id': id, 'x-part': String(part) }
	}),
	async read(id, part, pending) {
		return new Uint8Array(await invoke<ArrayBuffer>('profile_backup_read', { id, part, pending }));
	},
	finish: id => invoke('profile_backup_finish', { id }),
	list: () => invoke('profile_backup_list'),
	remove: (id, pending) => invoke('profile_backup_remove', { id, pending })
};

export async function backupIO(): Promise<BackupIO> {
	if (import.meta.env.DEV && testWindows) {
		const { testIO } = await import('./test-backup-io');
		return testIO;
	}
	return native;
}
