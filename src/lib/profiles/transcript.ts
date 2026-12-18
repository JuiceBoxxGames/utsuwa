import { db } from '$lib/db';
import { STORAGE_INVENTORY } from '$lib/db/storage-inventory';
import { chatStore } from '$lib/stores/chat.svelte';

const limit = 20;

// A switch reloads the WebView. Keep just the IDs of visible, durable chat
// turns in this window. Clearing the panel or closing the app stays private.
export async function rememberTranscript() {
	const key = STORAGE_INVENTORY.sessionTranscript;
	const messages = chatStore.transcript.slice(-limit).reverse();
	if (!messages.length) {
		sessionStorage.removeItem(key);
		return;
	}
	const rows = await db.conversationTurns.orderBy(':id').reverse().limit(limit).toArray();
	const ids: number[] = [];
	let cursor = 0;
	for (const { role, content } of messages) {
		const index = rows.findIndex((r, i) => i >= cursor && r.role === role && r.content === content);
		if (index < 0) continue;
		ids.push(rows[index].id!);
		cursor = index + 1;
	}
	sessionStorage.setItem(key, JSON.stringify(ids.reverse()));
}

export async function restoreTranscript() {
	const key = STORAGE_INVENTORY.sessionTranscript;
	const raw = sessionStorage.getItem(key);
	if (!raw) return;
	sessionStorage.removeItem(key);
	const ids = JSON.parse(raw);
	if (!Array.isArray(ids) || ids.length > limit || !ids.every(Number.isSafeInteger)) return;
	const turns = await db.conversationTurns.bulkGet(ids);
	chatStore.restoreTranscript(turns.flatMap(row =>
		row && typeof row.content === 'string' && (row.role === 'user' || row.role === 'assistant') ? [{
			id: 'turn-' + row.id, role: row.role, content: row.content, timestamp: new Date(row.createdAt)
		}] : []));
}
