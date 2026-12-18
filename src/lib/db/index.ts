import { UtsuwaDatabase } from './database';
import { STORAGE_INVENTORY } from './storage-inventory';

export * from './database';
export const db = new UtsuwaDatabase(STORAGE_INVENTORY);
