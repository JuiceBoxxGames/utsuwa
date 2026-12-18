import { localStorageKey } from '$lib/paraglide/runtime';
import { DIRECTORY_SIGNAL, PROFILE_CHANNEL } from '$lib/db/storage-inventory';
import type { Catalog } from './catalog';
import { validateDestination } from './directory';
import { testWindows } from './runtime';

export type Failure = 'busy' | 'save' | 'peer' | 'destination' | 'backup' | 'name' | 'photos' | 'remove';
export class SwitchFailure extends Error {
	kind: Failure;
	constructor(kind: Failure) {
		super(kind);
		this.kind = kind;
	}
}

type Step = 'prepare' | 'verify';
type Packet =
	| { ticket: string; action: 'prepare'; activation: string }
	| { ticket: string; action: 'verify'; catalog: Catalog }
	| { ticket: string; action: 'ack'; step: Step; error?: Failure }
	| { ticket: string; action: 'release' | 'heartbeat' };

interface Hooks {
	activation(): string;
	pause(remote: boolean): Promise<void>;
	resume(): void;
	sync(): Promise<void>;
}

async function hasPeer() {
	if (testWindows) return testWindows === 'pair';
	const { getAllWindows, getCurrentWindow } = await import('@tauri-apps/api/window');
	const current = getCurrentWindow().label;
	return (await getAllWindows()).some(w => w.label !== current && (w.label === 'main' || w.label === 'overlay'));
}

// The two WebViews have separate JS heaps. Pause both before preparing data.
// After either success or cancellation each reads the same committed directory.
// No prompts, credentials or conversation text travel over this channel.
export function coordinate(hooks: Hooks) {
	const bus = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(PROFILE_CHANNEL);
	let held: string | null = null;
	let preparing: Promise<void> | undefined;
	let releasing = false;
	let pending: { step: Step; answer(error?: Failure): void } | undefined;
	let watchdog: ReturnType<typeof setTimeout> | undefined;

	const post = (message: Packet) => bus?.postMessage(message);
	function watch(ticket: string) {
		clearTimeout(watchdog);
		// If the coordinating window dies, use the last committed profile.
		watchdog = setTimeout(() => { void release(ticket); }, 30_000);
	}

	async function release(ticket: string) {
		if (held !== ticket || releasing) return;
		releasing = true;
		clearTimeout(watchdog);
		try {
			// A timeout can arrive while the other window is still waiting
			// on a reminder or an IndexedDB write. Resume after that pause
			// settles, or a late completion could leave the UI inert.
			await preparing?.catch(() => {});
			await hooks.sync();
		} finally {
			preparing = undefined;
			releasing = false;
			held = null;
			hooks.resume();
		}
	}

	function ask(message: Extract<Packet, { action: Step }>): Promise<void> {
		return new Promise((resolve, reject) => {
			const timeout = setTimeout(() => pending?.answer('peer'), 8000);
			pending = { step: message.action, answer(error) {
				clearTimeout(timeout);
				pending = undefined;
				if (error) reject(new SwitchFailure(error));
				else resolve();
			} };
			post(message);
		});
	}

	if (bus) bus.onmessage = async ({ data }: MessageEvent<Packet>) => {
		const { action, ticket } = data;
		if (action === 'prepare') {
			if (held || data.activation !== hooks.activation()) {
				post({ action: 'ack', ticket, step: action, error: 'busy' });
				return;
			}
			held = ticket;
			watch(ticket);
			try {
				preparing = hooks.pause(true);
				await preparing;
				if (held === ticket && !releasing) post({ action: 'ack', ticket, step: action });
			} catch (e) {
				post({ action: 'ack', ticket, step: action, error: e instanceof SwitchFailure ? e.kind : 'save' });
				await release(ticket);
			}
			return;
		}
		if (ticket !== held || releasing) return;
		if (action === 'heartbeat') watch(ticket);
		if (action === 'ack' && pending?.step === data.step) pending.answer(data.error);
		if (action === 'release') await release(ticket);
		if (action === 'verify') {
			try {
				await validateDestination(data.catalog);
				post({ action: 'ack', ticket, step: action });
			} catch {
				post({ action: 'ack', ticket, step: action, error: 'destination' });
			}
		}
	};

	const refresh = () => { if (!held) void hooks.sync(); };
	const onStorage = (e: StorageEvent) => { if (e.key === DIRECTORY_SIGNAL || e.key === localStorageKey) refresh(); };
	window.addEventListener('storage', onStorage);
	window.addEventListener('pageshow', refresh);
	window.addEventListener('focus', refresh);
	refresh();

	return {
		async run(work: (verify: (catalog: Catalog) => Promise<void>) => Promise<void>) {
			if (held) throw new SwitchFailure('busy');
			const ticket = crypto.randomUUID();
			held = ticket;
			let heartbeat: ReturnType<typeof setInterval> | undefined;
			try {
				await hooks.pause(false);
				const paired = await hasPeer();
				if (paired) {
					if (!bus) throw new SwitchFailure('peer');
					await ask({ action: 'prepare', ticket, activation: hooks.activation() });
					heartbeat = setInterval(() => post({ action: 'heartbeat', ticket }), 4000);
				}
				await work(async catalog => {
					await validateDestination(catalog);
					if (paired) await ask({ action: 'verify', ticket, catalog });
				});
			} finally {
				clearInterval(heartbeat);
				post({ action: 'release', ticket });
				await release(ticket);
			}
		},
		close() {
			clearTimeout(watchdog);
			window.removeEventListener('storage', onStorage);
			window.removeEventListener('pageshow', refresh);
			window.removeEventListener('focus', refresh);
			bus?.close();
		}
	};
}
