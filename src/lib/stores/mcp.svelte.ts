/**
 * MCP server + tool state. Server configs live in localStorage (like the other
 * provider keys); the capability probe tells the web build whether the server
 * has MCP enabled (`MCP_ENABLED=server`) — on desktop the client-side path is
 * always available.
 */
import { browser } from '$app/environment';
import { saveSetting } from '$lib/profiles/pending-settings.svelte';
import { STORAGE_INVENTORY } from '$lib/db/storage-inventory';
import type {
	ImageSearchToolSelection,
	McpServerConfig,
	McpServerError,
	McpTool
} from '$lib/types/mcp';
import { getMcpCapability, listTools } from '$lib/services/mcp/capability';
import { parseImageSearchTool, serializeImageSearchTool } from './mcp-image-tool-storage.ts';
import {
	resolveCapabilityFromProbe,
	singleFlight,
	type McpCapabilityState
} from '$lib/services/mcp/protocol';

const STORAGE_KEY = STORAGE_INVENTORY.localStorage.mcp;
const IMAGE_SEARCH_KEY = STORAGE_INVENTORY.localStorage.imageSearchTool;

function loadImageSearchTool(): ImageSearchToolSelection | null {
	if (!browser) return null;
	try {
		return parseImageSearchTool(localStorage.getItem(IMAGE_SEARCH_KEY));
	} catch {
		return null;
	}
}

function loadSaved(): McpServerConfig[] {
	if (!browser) return [];
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw) as McpServerConfig[];
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

function persist(next: McpServerConfig[]) {
	if (browser) saveSetting(STORAGE_KEY, JSON.stringify(next));
}

function persistImageSearchTool(next: ImageSearchToolSelection | null) {
	if (!browser) return;
	const raw = serializeImageSearchTool(next);
	if (raw) saveSetting(IMAGE_SEARCH_KEY, raw);
	else saveSetting(IMAGE_SEARCH_KEY, null);
}

// The app and the desktop overlay are separate webviews with one localStorage.
// Keep their MCP snapshots (and the picture-tool choice) in step.
if (browser) {
	window.addEventListener('storage', (event) => {
		if (event.key === STORAGE_KEY) {
			servers = loadSaved();
			tools = [];
			serverErrors = [];
			if (servers.some((server) => server.enabled)) void fetchTools();
		} else if (event.key === IMAGE_SEARCH_KEY) {
			imageSearchTool = loadImageSearchTool();
		}
	});
}

let servers = $state<McpServerConfig[]>(loadSaved());
let imageSearchTool = $state<ImageSearchToolSelection | null>(loadImageSearchTool());
let tools = $state<McpTool[]>([]);
let serverErrors = $state<McpServerError[]>([]);
let isLoadingTools = $state(false);
/** Set when a mutation lands while a fetch is in flight (coalesced). */
let refetchQueued = false;
let toolsError = $state<string | null>(null);
let capability = $state<McpCapabilityState>('unknown');

export interface McpToolConfirmation {
	serverName: string;
	toolName: string;
	args: Record<string, unknown>;
}

// One dialog at a time; parallel calls from a round wait in line.
let confirmations = $state.raw<Array<McpToolConfirmation & { resolve: (run: boolean) => void }>>([]);

/**
 * Probe the server route once: a 404 means MCP is disabled on this deployment,
 * so the settings page can explain why nothing works and the chat never sends
 * MCP tools.
 */
const detectCapability = singleFlight(async (): Promise<void> => {
	if (getMcpCapability() === 'client') {
		capability = 'client';
		return;
	}
	try {
		const res = await fetch('/api/mcp/tools', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ servers: [] })
		});
		capability = resolveCapabilityFromProbe(res.status, capability);
	} catch {
		// Network hiccup: keep a capability we already know instead of
		// downgrading (re-probes happen on every settings visit now).
		if (capability === 'unknown') capability = 'none';
	}
});

async function fetchTools(): Promise<void> {
	const enabled = servers.filter((s) => s.enabled);
	if (enabled.length === 0) {
		tools = [];
		serverErrors = [];
		toolsError = null;
		return;
	}
	if (capability === 'unknown') await detectCapability();
	if (capability === 'none') {
		tools = [];
		serverErrors = [];
		return;
	}
	if (isLoadingTools) {
		// Coalesce rapid server mutations: one follow-up fetch picks up the
		// latest state instead of racing parallel list requests.
		refetchQueued = true;
		return;
	}

	isLoadingTools = true;
	toolsError = null;
	try {
		const result = await listTools(enabled);
		tools = result.tools;
		serverErrors = result.errors;
	} catch (err) {
		toolsError = err instanceof Error ? err.message : 'Failed to load tools';
		tools = [];
		serverErrors = [];
	} finally {
		isLoadingTools = false;
		if (refetchQueued) {
			refetchQueued = false;
			void fetchTools();
		}
	}
}

/**
 * Lazy load used by the chat pipeline: only hits the network when servers are
 * configured and tools are not loaded yet.
 */
async function ensureTools(): Promise<void> {
	if (!servers.some((s) => s.enabled)) return;
	if (capability === 'unknown') await detectCapability();
	if (capability === 'none') return;
	if (tools.length > 0 || isLoadingTools) return;
	await fetchTools();
}

/**
 * Explicit refresh (settings page mount, refresh button): re-probe the server
 * capability first so a changed `MCP_ENABLED` setting is picked up without a
 * full reload, then reload the tool list.
 */
async function refreshTools(): Promise<void> {
	await detectCapability();
	await fetchTools();
}

export const mcpStore = {
	get servers() {
		return servers;
	},
	get imageSearchTool() {
		return imageSearchTool;
	},
	get tools() {
		return tools;
	},
	get serverErrors() {
		return serverErrors;
	},
	get isLoadingTools() {
		return isLoadingTools;
	},
	get toolsError() {
		return toolsError;
	},
	get capability() {
		return capability;
	},
	get serverEnabled() {
		return capability === 'server' || capability === 'client';
	},
	get enabledServers() {
		return servers.filter((s) => s.enabled);
	},
	get hasActiveTools() {
		return (capability === 'server' || capability === 'client') && tools.length > 0;
	},

	addServer(config: Omit<McpServerConfig, 'id'>) {
		const newServer: McpServerConfig = { askBeforeRun: true, ...config, id: crypto.randomUUID() };
		servers = [...servers, newServer];
		persist(servers);
		if (newServer.enabled) void fetchTools();
	},

	updateServer(id: string, updates: Partial<McpServerConfig>) {
		servers = servers.map((s) => (s.id === id ? { ...s, ...updates } : s));
		persist(servers);
		void fetchTools();
	},

	removeServer(id: string) {
		servers = servers.filter((s) => s.id !== id);
		persist(servers);
		void fetchTools();
	},

	toggleServer(id: string) {
		servers = servers.map((s) => (s.id === id ? { ...s, enabled: !s.enabled } : s));
		persist(servers);
		void fetchTools();
	},

	get pendingConfirmation(): McpToolConfirmation | null {
		return confirmations[0] ?? null;
	},

	/** A stopped turn takes its unanswered prompt with it, declined. */
	confirmToolCall(request: McpToolConfirmation, signal?: AbortSignal): Promise<boolean> {
		if (signal?.aborted) return Promise.resolve(false);
		return new Promise((resolve) => {
			const entry = { ...request, resolve };
			confirmations = [...confirmations, entry];
			signal?.addEventListener(
				'abort',
				() => {
					confirmations = confirmations.filter((c) => c !== entry);
					resolve(false);
				},
				{ once: true }
			);
		});
	},

	answerConfirmation(run: boolean) {
		const [first, ...rest] = confirmations;
		if (!first) return;
		confirmations = rest;
		first.resolve(run);
	},

	setImageSearchTool(next: ImageSearchToolSelection | null) {
		imageSearchTool = next;
		persistImageSearchTool(next);
	},

	refreshTools,
	ensureTools,
	detectCapability
};
