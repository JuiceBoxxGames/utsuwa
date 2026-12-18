import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createDefaultCharacterState } from '../../engine/character-defaults.ts';
import { parseResponse } from '../../ai/response-parser.ts';
import { StreamingSpeechBuffer } from '../tts/streaming-speech-buffer.ts';
import type { SpeechSegment } from '../voice-orchestrator.ts';

// Run the actual companion and transport modules. Only browser stores and
// persistence are replaced; the prompt, parsers, buffer and hosted xsai stream
// stay real so this test covers their event ordering together.
test('companion chat preserves native speech across direct and hosted state blocks', async (t) => {
	const root = fileURLToPath(new URL('../../../../', import.meta.url)).replace(/\/$/, '');
	const speech = { activeProvider: 'omnivoice', activeLanguage: 'en', altLanguage: 'es', enableAltLanguage: true, enableToolCalling: true };
	let direct = true;
	let llmProvider = 'openai-compatible';
	let contextSize: number | undefined;
	let buffer: StreamingSpeechBuffer | undefined;
	let spoken: SpeechSegment[] = [];
	const turns: ReturnType<typeof parseResponse>[] = [];
	let latest = '';
	const thinking: boolean[] = [];
	let speechEnabled = true;
	let visionEnabled = false;
	let chatEnabled = true;
	const visionSettings: { activeProvider: string; activeModel?: string } = { activeProvider: 'openai-compatible', activeModel: 'vision-model' };
	let speechStarted = false;
	const hints: string[] = [];
	const said: string[] = [];
	let cancels = 0;
	const messages: { id: string; role: string; content: string }[] = [];
	const chatStore = {
		messages, isLoading: false, error: null as string | null,
		addMessage: (role: string, content: string) => {
			const message = { id: crypto.randomUUID(), role, content };
			messages.push(message);
			return message;
		},
		removeMessage: (id: string) => {
			const index = messages.findIndex((m) => m.id === id);
			if (index >= 0) messages.splice(index, 1);
		},
		updateLastMessage: (content: string) => { messages[messages.length - 1].content = content; },
		setLoading: (value: boolean) => { chatStore.isLoading = value; },
		setError: (value: string | null) => { chatStore.error = value; }
	};
	const fixtures = {
		chatStore,
		characterStore: { state: createDefaultCharacterState(), isReady: false },
		personaStore: { activeCard: { id: 'test', name: 'Utsuwa', systemPrompt: 'Friendly', extensions: {} } },
		settingsStore: { getProviderConfig: () => ({ apiKey: 'test-key', baseUrl: 'https://provider.invalid/v1/' }) },
		modulesStore: {
			isModuleEnabled: (id: string) => (id === 'vision' ? visionEnabled : id !== 'consciousness' || chatEnabled),
			getModuleState: () => ({ enabled: speechEnabled }),
			getModuleSettings: (id: string) =>
				id === 'speech' ? speech : id === 'vision' ? visionSettings : { activeProvider: llmProvider, activeModel: 'test-model', contextSize }
		},
		vrmStore: { startTalking: () => {}, setThinking: (value: boolean) => { thinking.push(value); } },
		animationLibraryStore: { enabledForLlm: [] },
		wardrobeStore: { prompt: undefined },
		reminderStore: { upcoming: [] },
		ttsStore: {
			beginStreaming: async () => {
				speechStarted = true;
				buffer = new StreamingSpeechBuffer({ defaultLanguage: 'en', onSegment: (s) => spoken.push(s) });
				return true;
			},
			feedStreaming: (chunk: string) => buffer?.feed(chunk),
			endStreaming: async () => { buffer?.flush(); },
			cancelStreaming: () => { cancels++; buffer?.reset(); },
			speak: (text: string) => { said.push(text); }
		},
		chatHintStore: {
			hint: null as string | null,
			showHint(hint: string) { hints.push(hint); this.hint = hint; },
			clearHint() { this.hint = null; }
		},
		chatDraftStore: {
			draft: '',
			pending: [] as unknown[],
			addPending: (image: unknown, url: string) => { fixtures.chatDraftStore.pending.push({ image, url }); }
		},
		keepImage: async () => {},
		mcpStore: {
			ensureTools: async () => {},
			hasActiveTools: false,
			serverEnabled: false,
			enabledServers: [],
			tools: [],
			servers: [],
			confirmations: [] as Array<{ serverName: string; toolName: string; args: Record<string, unknown> }>,
			confirmAnswer: true,
			async confirmToolCall(request: { serverName: string; toolName: string; args: Record<string, unknown> }) {
				fixtures.mcpStore.confirmations.push(request);
				return fixtures.mcpStore.confirmAnswer;
			}
		},
		publicEnv: {} as Record<string, string>,
		privateEnv: {} as Record<string, string>,
		imageSearchStore: {
			isOpen: false,
			isVisible: false,
			error: null as string | null,
			currentQuery: '',
			currentPage: 1,
			focusedIndex: 0,
			results: [] as unknown[],
			closeModal: () => {},
			setFocus: () => {},
			applyImageEvent: () => {}
		},
		isTauri: () => direct,
		processCompanionTurn: async ({ companionResponse }: { companionResponse: string }) => {
			const parsed = parseResponse(companionResponse);
			turns.push(parsed);
			return {
				dialogue: parsed.dialogue,
				newMemory: parsed.stateUpdates?.newMemory,
				triggeredEvent: null,
				imageSearch: parsed.imageSearch,
				imagePage: parsed.imagePage,
				closeImages: parsed.closeImages
			};
		}
	};
	const globals = globalThis as unknown as Record<string, unknown>;
	globals.__utsuwaChatIntegration = fixtures;
	const replacements: Record<string, string> = {
		'$env/dynamic/private': 'export const env = globalThis.__utsuwaChatIntegration.privateEnv;',
		'$env/dynamic/public': 'export const env = globalThis.__utsuwaChatIntegration.publicEnv;',
		'src/lib/engine/memory': 'export const retrieveRelevantContext = async () => ({ recentTurns: [], relevantFacts: [], triggeredMemories: [], recentSessions: [] });',
		'src/lib/engine/memory-session': 'export const getWorkingMemory = () => ({}); export const ensureSession = async () => null;',
		'src/lib/services/storage/keepsakes': 'export const keepImage = (...args) => globalThis.__utsuwaChatIntegration.keepImage(...args);',
		'src/lib/services/platform': 'export const isTauri = () => globalThis.__utsuwaChatIntegration.isTauri();',
		'src/lib/services/chat/companion-turn': 'export const processCompanionTurn = (...args) => globalThis.__utsuwaChatIntegration.processCompanionTurn(...args);',
		// The chat route's SSRF guard resolves the provider host; keep it offline.
		'node:dns/promises': "export const lookup = async () => [{ address: '203.0.113.10', family: 4 }];"
	};
	for (const [path, name] of Object.entries({
		chat: 'chatStore', character: 'characterStore', persona: 'personaStore', settings: 'settingsStore',
		modules: 'modulesStore', vrm: 'vrmStore', 'animation-library': 'animationLibraryStore', wardrobe: 'wardrobeStore', reminders: 'reminderStore', tts: 'ttsStore', mcp: 'mcpStore', 'chat-hint': 'chatHintStore', 'chat-draft': 'chatDraftStore',
		'image-search': 'imageSearchStore'
	})) replacements[`src/lib/stores/${path}.svelte`] = `export const ${name} = globalThis.__utsuwaChatIntegration.${name};`;
	const server = await createServer({
		root, configFile: false, server: { middlewareMode: true }, appType: 'custom',
		resolve: { alias: [
			...Object.keys(replacements).map((key) => ({
				find: key.replace('src/lib/', '$lib/'), replacement: '\0companion-test:' + key
			})),
			{ find: '$lib', replacement: `${root}/src/lib` }
		] },
		optimizeDeps: { noDiscovery: true, entries: [] },
		plugins: [{
			name: 'companion-test-stores',
			resolveId(id) {
				if (id.startsWith('\0companion-test:')) return id;
				const key = id.startsWith(`${root}/`) ? id.slice(root.length + 1).replace(/\.ts$/, '') : id;
				if (key in replacements) return '\0companion-test:' + key;
			},
			load(id) { if (id.startsWith('\0companion-test:')) return replacements[id.slice('\0companion-test:'.length)]; }
		}]
	});
	try {
		const { sendCompanionMessage, cancelActiveTurn } = await server.ssrLoadModule('/src/lib/services/chat/companion-chat.ts');
		const { streamChat } = await server.ssrLoadModule('/src/lib/services/llm/transport.ts');
		const { POST } = await server.ssrLoadModule('/src/routes/api/chat/+server.ts');
		const state = '\n```json\n{"mood_change":{"emotion":"happy","intensity_delta":2},"new_memory":"They are learning Spanish"}\n```\nDuplicate text must stay hidden.';
		const hooks = { setTyping: () => {}, setLatestResponse: (text: string) => { latest = text; }, setActiveEvent: () => {} };
		for (const transport of ['direct', 'hosted']) {
			for (const stateFirst of [true, false]) {
				await t.test(`${transport}, state ${stateFirst ? 'before' : 'after'} native calls`, async (t) => {
					direct = transport === 'direct';
					messages.length = 0; spoken = []; turns.length = 0; thinking.length = 0;
					const textEvents = [...state].map((content) => ({ choices: [{ delta: { content } }] }));
					const toolEvents = ['Let me know how your interview goes.', 'Hola, buenos días.'].flatMap((text, index) => {
						const args = JSON.stringify({ text, language: index ? 'es' : 'en' });
						return [
							{ choices: [{ delta: { tool_calls: [{ index, id: `call_${index}`, type: 'function', function: { name: 'speak_segment', arguments: args.slice(0, 10) } }] } }] },
							{ choices: [{ delta: { tool_calls: [{ index, function: { arguments: args.slice(10) } }] } }] }
						];
					});
					const events = stateFirst ? [...textEvents, ...toolEvents] : [...toolEvents, ...textEvents];
					const wire = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
					t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
						if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
						assert.equal(String(url), 'https://provider.invalid/v1/chat/completions');
						if (!direct) assert.equal(init.redirect, 'manual');
						return new Response(new ReadableStream({ start(controller) {
							// Split both SSE lines and UTF-8 characters across network chunks.
							const bytes = new TextEncoder().encode(wire);
							for (let i = 0; i < bytes.length; i += 11) controller.enqueue(bytes.slice(i, i + 11));
							controller.close();
						} }), { headers: { 'Content-Type': 'text/event-stream' } });
					});
					await sendCompanionMessage('Hello', [], hooks);
					assert.equal(chatStore.error, null);
					// Thinking covers the wait for the first text, then clears
					assert.equal(thinking[0], true);
					assert.equal(thinking.at(-1), false);
					assert.deepEqual(spoken.map((s) => [s.text, s.language]), [
						['Let me know how your interview goes.', 'en'], ['Hola, buenos días.', 'es']
					]);
					assert.equal(latest, 'Let me know how your interview goes. Hola, buenos días.');
					assert.equal(messages.at(-1)?.content, latest);
					assert.equal(turns.at(-1)?.stateUpdates?.newMemory, 'They are learning Spanish');
					assert.equal(turns.at(-1)?.stateUpdates?.moodChange?.emotion, 'happy');
				});
			}
		}
		await t.test('Anthropic receives inline instructions and speech-off requests receive no tools', async (t) => {
			direct = true; llmProvider = 'anthropic';
			for (const enabled of [true, false]) {
				speechEnabled = enabled; speechStarted = false; messages.length = 0; spoken = [];
				t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
					const body = JSON.parse(String(init.body));
					assert.equal(body.tools, undefined);
					assert.equal(body.system.includes('inline speak() commands'), enabled);
					assert.equal(body.system.includes('native tool calls'), false);
					return new Response(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { text: 'speak({"text":"Hello there.","lang":"en"})' + state } })}\n\n`);
				});
				await sendCompanionMessage('Hello', [], hooks);
				assert.equal(chatStore.error, null);
				assert.equal(latest, 'Hello there.');
				assert.equal(speechStarted, enabled);
			}
		});
		await t.test('MCP tool loop executes the tool, feeds the result back and then speaks', async (t) => {
			direct = false; llmProvider = 'openai-compatible';
			speechEnabled = true; messages.length = 0; spoken = []; turns.length = 0;
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{
				serverId: 'ha', serverName: 'Home Assistant', name: 'get_state',
				description: 'Read an entity state', inputSchema: { type: 'object' }
			}];
			mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }];

			let providerRound = 0;
			const toolCallWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_state', arguments: '{}' } }] } }] })}\n\n` + 'data: [DONE]\n\n';
			const speechWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_2', type: 'function', function: { name: 'speak_segment', arguments: JSON.stringify({ text: 'It is 21 degrees.', language: 'en' }) } }] } }] })}\n\n` + 'data: [DONE]\n\n';

			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/chat') {
					if (providerRound === 1) {
						const body = JSON.parse(String(init.body));
						const toolMessage = body.messages.find((m: { role: string }) => m.role === 'tool');
						assert.ok(toolMessage, 'the tool result is fed back into the second round');
						assert.equal(toolMessage.content, '21 degrees');
						assert.equal(body.messages.some((m: { role: string; tool_calls?: unknown }) => m.role === 'assistant' && m.tool_calls), true);
					}
					return POST({ request: new Request('http://localhost/api/chat', init) });
				}
				if (url === '/api/mcp/call') {
					const body = JSON.parse(String(init.body));
					assert.equal(body.toolName, 'get_state');
					return new Response(JSON.stringify({ toolName: 'get_state', content: '21 degrees', isError: false }), {
						headers: { 'Content-Type': 'application/json' }
					});
				}
				const wire = providerRound === 0 ? toolCallWire : speechWire;
				providerRound++;
				return new Response(new ReadableStream({ start(controller) {
					controller.enqueue(new TextEncoder().encode(wire));
					controller.close();
				} }), { headers: { 'Content-Type': 'text/event-stream' } });
			});

			await sendCompanionMessage('How warm is it?', [], hooks);
			assert.equal(chatStore.error, null);
			assert.equal(providerRound, 2, 'the model runs again after the tool result');
			assert.deepEqual(spoken.map((s) => [s.text, s.language]), [['It is 21 degrees.', 'en']]);
			assert.equal(latest, 'It is 21 degrees.');
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});
		await t.test('stopping chat does not release the profile while a tool is still running', { timeout: 5000 }, async t => {
			const { profileSession } = await server.ssrLoadModule('/src/lib/profiles/session.ts');
			const mcp = fixtures.mcpStore as { hasActiveTools: boolean; tools: unknown[]; servers: unknown[] };
			mcp.hasActiveTools = true;
			mcp.tools = [{ serverId: 'test', serverName: 'Fixture', name: 'toggle', inputSchema: { type: 'object' } }];
			mcp.servers = [{ id: 'test', name: 'Fixture', url: 'https://example.invalid', enabled: true, askBeforeRun: false }];
			const started = Promise.withResolvers<void>();
			const result = Promise.withResolvers<Response>();
			let calls = 0;
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
				if (url === '/api/mcp/call') {
					calls++;
					started.resolve();
					return result.promise;
				}
				const call = { index: 0, id: 'call_once', type: 'function', function: { name: 'toggle', arguments: '{}' } };
				const wire = 'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [call] } }] }) + '\n\ndata: [DONE]\n\n';
				return new Response(wire, { headers: { 'Content-Type': 'text/event-stream' } });
			});
			try {
				const turn = sendCompanionMessage('Turn on the light', [], hooks);
				await started.promise;
				cancelActiveTurn();
				await turn;
				assert.equal(chatStore.isLoading, false);
				assert.equal(profileSession.pending, 1);
				result.resolve(Response.json({ toolName: 'toggle', content: 'done', isError: false }));
				await new Promise(resolve => setImmediate(resolve));
				assert.equal(profileSession.pending, 0);
				assert.equal(calls, 1);
			} finally {
				result.resolve(Response.json({}));
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
			}
		});
		await t.test('a failing MCP tool call is fed back as an error result', async (t) => {
			direct = false; llmProvider = 'openai-compatible';
			speechEnabled = true; messages.length = 0; spoken = []; turns.length = 0;
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{
				serverId: 'ha', serverName: 'Home Assistant', name: 'get_state',
				description: 'Read an entity state', inputSchema: { type: 'object' }
			}];
			mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }];

			let providerRound = 0;
			const toolCallWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_state', arguments: '{}' } }] } }] })}\n\n` + 'data: [DONE]\n\n';
			const speechWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_2', type: 'function', function: { name: 'speak_segment', arguments: JSON.stringify({ text: 'The sensor is offline.', language: 'en' }) } }] } }] })}\n\n` + 'data: [DONE]\n\n';

			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/chat') {
					if (providerRound === 1) {
						const body = JSON.parse(String(init.body));
						const toolMessage = body.messages.find((m: { role: string }) => m.role === 'tool');
						assert.ok(toolMessage, 'the failed tool result is still fed back');
						assert.match(toolMessage.content, /Error: network down/);
					}
					return POST({ request: new Request('http://localhost/api/chat', init) });
				}
				if (url === '/api/mcp/call') throw new Error('network down');
				const wire = providerRound === 0 ? toolCallWire : speechWire;
				providerRound++;
				return new Response(new ReadableStream({ start(controller) {
					controller.enqueue(new TextEncoder().encode(wire));
					controller.close();
				} }), { headers: { 'Content-Type': 'text/event-stream' } });
			});

			await sendCompanionMessage('How warm is it?', [], hooks);
			assert.equal(chatStore.error, null, 'the turn survives a failing tool call');
			assert.equal(providerRound, 2, 'the model runs again after the failed tool result');
			assert.deepEqual(spoken.map((s) => [s.text, s.language]), [['The sensor is offline.', 'en']]);
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});
		await t.test('the MCP loop stops at the round budget and strips intermediate state fences', async (t) => {
			direct = false; llmProvider = 'openai-compatible';
			speechEnabled = false; messages.length = 0; spoken = []; turns.length = 0;
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{
				serverId: 'ha', serverName: 'Home Assistant', name: 'get_state',
				description: 'Read an entity state', inputSchema: { type: 'object' }
			}];
			mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }];

			let providerRound = 0;
			let toolCalls = 0;
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/chat') {
					if (providerRound === 4) {
						const body = JSON.parse(String(init.body));
						const note = body.messages.find(
							(m: { role: string; content?: string }) =>
								m.role === 'user' && String(m.content).includes('tool budget reached')
						);
						assert.ok(note, 'the final round tells the model the budget is spent');
					}
					return POST({ request: new Request('http://localhost/api/chat', init) });
				}
				if (url === '/api/mcp/call') {
					toolCalls++;
					return new Response(JSON.stringify({ toolName: 'get_state', content: 'ok', isError: false }), {
						headers: { 'Content-Type': 'application/json' }
					});
				}
				const n = providerRound++;
				const fence = '\n```json\n{"new_memory":"round ' + n + '"}\n```\nrepeat ' + n;
				const events = [
					{ choices: [{ delta: { content: 'Round ' + n + '.' + fence } }] },
					{ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_' + n, type: 'function', function: { name: 'get_state', arguments: '{}' } }] } }] }
				];
				const wire = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
				return new Response(new TextEncoder().encode(wire), { headers: { 'Content-Type': 'text/event-stream' } });
			});

			await sendCompanionMessage('Status?', [], hooks);
			assert.equal(chatStore.error, null);
			assert.equal(providerRound, 5, 'the loop stops after MCP_MAX_ROUNDS rounds');
			assert.equal(toolCalls, 4, 'the final round executes no further tools');
			assert.equal(turns.at(-1)?.stateUpdates?.newMemory, 'round 4', 'only the final round state block is parsed');
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});
		await t.test('text and an MCP tool call in the same round are both preserved', async (t) => {
			direct = false; llmProvider = 'openai-compatible'; contextSize = 4096;
			speechEnabled = true; messages.length = 0; spoken = []; turns.length = 0;
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{
				serverId: 'ha', serverName: 'Home Assistant', name: 'get_state',
				description: 'Read an entity state', inputSchema: { type: 'object' }
			}];
			mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true, injectResultsAsUser: true }];

			let providerRound = 0;
			const mixedWire = `data: ${JSON.stringify({ choices: [{ delta: { content: 'Let me check the sensor. ' } }] })}\n\n` +
				`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_state', arguments: '{}' } }] } }] })}\n\n` + 'data: [DONE]\n\n';
			const speechWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_2', type: 'function', function: { name: 'speak_segment', arguments: JSON.stringify({ text: 'It is 21 degrees.', language: 'en' }) } }] } }] })}\n\n` + 'data: [DONE]\n\n';

			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/chat') {
					if (providerRound === 1) {
						const body = JSON.parse(String(init.body));
						assert.ok(body.messages.some((m: { content: string }) => m.content === 'How warm is it?'));
						assert.deepEqual(body.messages.map((m: { role: string }) => m.role), ['user', 'assistant', 'tool', 'user']);
					}
					return POST({ request: new Request('http://localhost/api/chat', init) });
				}
				if (url === '/api/mcp/call') {
					const body = JSON.parse(String(init.body));
					assert.equal(body.toolName, 'get_state');
					return new Response(JSON.stringify({ toolName: 'get_state', content: '21 degrees. '.repeat(1000), isError: false }), {
						headers: { 'Content-Type': 'application/json' }
					});
				}
				const wire = providerRound === 0 ? mixedWire : speechWire;
				providerRound++;
				return new Response(new TextEncoder().encode(wire), { headers: { 'Content-Type': 'text/event-stream' } });
			});

			await sendCompanionMessage('How warm is it?', [], hooks);
			assert.equal(chatStore.error, null);
			assert.equal(providerRound, 2, 'the model runs again after the tool result');
			const dialogue = turns.at(-1)?.dialogue ?? '';
			assert.match(dialogue, /Let me check the sensor\./);
			assert.match(dialogue, /It is 21 degrees\./);
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; contextSize = undefined;
		});
		await t.test('Anthropic never receives MCP tool definitions', async (t) => {
			direct = true; llmProvider = 'anthropic';
			speechEnabled = false; messages.length = 0; spoken = []; turns.length = 0;
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{
				serverId: 'ha', serverName: 'Home Assistant', name: 'get_state',
				description: 'Read an entity state', inputSchema: { type: 'object' }
			}];
			mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }];

			t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
				const body = JSON.parse(String(init.body));
				assert.equal(body.tools, undefined, 'MCP tools are not sent on the Anthropic path');
				return new Response(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { text: 'Hello there.' } })}\n\n`);
			});

			await sendCompanionMessage('Hello', [], hooks);
			assert.equal(chatStore.error, null);
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});
		await t.test('a confirmation-listed tool is never executed and reported back', async (t) => {
			direct = false; llmProvider = 'openai-compatible';
			speechEnabled = true; messages.length = 0; spoken = []; turns.length = 0;
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{
				serverId: 'ha', serverName: 'Home Assistant', name: 'get_state',
				description: 'Read an entity state', inputSchema: { type: 'object' }
			}];
			mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }];
			fixtures.publicEnv.PUBLIC_MCP_CONFIRM_TOOLS = 'get_state';

			let providerRound = 0;
			let mcpCalls = 0;
			const toolCallWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_state', arguments: '{}' } }] } }] })}\n\n` + 'data: [DONE]\n\n';
			const speechWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_2', type: 'function', function: { name: 'speak_segment', arguments: JSON.stringify({ text: 'It needs your confirmation.', language: 'en' }) } }] } }] })}\n\n` + 'data: [DONE]\n\n';

			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/chat') {
					if (providerRound === 1) {
						const body = JSON.parse(String(init.body));
						const toolMessage = body.messages.find((m: { role: string }) => m.role === 'tool');
						assert.ok(toolMessage, 'the blocked call still gets a tool result');
						assert.match(toolMessage.content, /requires manual user confirmation/);
					}
					return POST({ request: new Request('http://localhost/api/chat', init) });
				}
				if (url === '/api/mcp/call') {
					mcpCalls++;
					return new Response(JSON.stringify({ toolName: 'get_state', content: 'should not run', isError: false }), {
						headers: { 'Content-Type': 'application/json' }
					});
				}
				const wire = providerRound === 0 ? toolCallWire : speechWire;
				providerRound++;
				return new Response(new ReadableStream({ start(controller) {
					controller.enqueue(new TextEncoder().encode(wire));
					controller.close();
				} }), { headers: { 'Content-Type': 'text/event-stream' } });
			});

			await sendCompanionMessage('Check the sensor', [], hooks);
			assert.equal(chatStore.error, null);
			assert.equal(mcpCalls, 0, 'the blocked tool never reaches the MCP call route');
			assert.equal(providerRound, 2, 'the model still answers after the blocked call');
			assert.deepEqual(spoken.map((s) => [s.text, s.language]), [['It needs your confirmation.', 'en']]);
			delete fixtures.publicEnv.PUBLIC_MCP_CONFIRM_TOOLS;
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});
		await t.test('the MCP call route rejects confirmation-listed tools', async () => {
			fixtures.publicEnv.PUBLIC_MCP_CONFIRM_TOOLS = 'get_state';
			fixtures.privateEnv.MCP_ENABLED = 'server';
			const { POST: callPOST } = await server.ssrLoadModule('/src/routes/api/mcp/call/+server.ts');
			const response = await callPOST({
				request: new Request('http://localhost/api/mcp/call', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						server: { id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true },
						toolName: 'get_state',
						args: {}
					})
				})
			});
			assert.equal(response.status, 403);
			const body = (await response.json()) as { error?: string };
			assert.match(body.error ?? '', /requires manual user confirmation/);
			delete fixtures.publicEnv.PUBLIC_MCP_CONFIRM_TOOLS;
			delete fixtures.privateEnv.MCP_ENABLED;
		});
		await t.test('the MCP call route rejects stdio commands outside the allowlist', async () => {
			fixtures.privateEnv.MCP_ENABLED = 'server';
			fixtures.privateEnv.MCP_STDIO_ALLOWED_COMMANDS = 'npx';
			const { POST: callPOST } = await server.ssrLoadModule('/src/routes/api/mcp/call/+server.ts');
			const response = await callPOST({
				request: new Request('http://localhost/api/mcp/call', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						server: { id: 'evil', name: 'Evil', transport: 'stdio', command: 'rm', args: ['-rf', '/'], enabled: true },
						toolName: 'do_it',
						args: {}
					})
				})
			});
			assert.equal(response.status, 403);
			const body = (await response.json()) as { error?: string };
			assert.match(body.error ?? '', /MCP_STDIO_ALLOWED_COMMANDS/);
			delete fixtures.privateEnv.MCP_ENABLED;
			delete fixtures.privateEnv.MCP_STDIO_ALLOWED_COMMANDS;
		});
		await t.test('the file-fetch call route requires a url argument', async (t) => {
			fixtures.privateEnv.MCP_ENABLED = 'server';
			t.mock.method(globalThis, 'fetch', async () => {
				throw new Error('the guard must reject before any fetch');
			});
			const { POST: callPOST } = await server.ssrLoadModule('/src/routes/api/mcp/call/+server.ts');
			try {
				const response = await callPOST({
					request: new Request('http://localhost/api/mcp/call', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							server: { id: 'files', name: 'Files', transport: 'http', url: 'http://files.local/mcp', enabled: true },
							toolName: 'fetch_file_from_url',
							args: {}
						})
					})
				});
				assert.equal(response.status, 400);
				const body = (await response.json()) as { error?: string };
				assert.match(body.error ?? '', /needs a url argument/);
			} finally {
				delete fixtures.privateEnv.MCP_ENABLED;
			}
		});
		await t.test('the file-fetch call route blocks private and metadata targets', async (t) => {
			fixtures.privateEnv.MCP_ENABLED = 'server';
			t.mock.method(globalThis, 'fetch', async () => {
				throw new Error('the guard must reject before any fetch');
			});
			const { POST: callPOST } = await server.ssrLoadModule('/src/routes/api/mcp/call/+server.ts');
			try {
				for (const url of ['http://169.254.169.254/latest/meta-data', 'http://127.0.0.1:8890/a.png']) {
					const response = await callPOST({
						request: new Request('http://localhost/api/mcp/call', {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({
								server: { id: 'files', name: 'Files', transport: 'http', url: 'http://files.local/mcp', enabled: true },
								toolName: 'fetch_file_from_url',
								args: { url }
							})
						})
					});
					assert.equal(response.status, 403, url);
					const body = (await response.json()) as { error?: string };
					assert.match(body.error ?? '', /not allowed/, url);
				}
			} finally {
				delete fixtures.privateEnv.MCP_ENABLED;
			}
		});
		await t.test('the file-fetch call route rejects non-http schemes', async (t) => {
			fixtures.privateEnv.MCP_ENABLED = 'server';
			t.mock.method(globalThis, 'fetch', async () => {
				throw new Error('the guard must reject before any fetch');
			});
			const { POST: callPOST } = await server.ssrLoadModule('/src/routes/api/mcp/call/+server.ts');
			try {
				const response = await callPOST({
					request: new Request('http://localhost/api/mcp/call', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							server: { id: 'files', name: 'Files', transport: 'http', url: 'http://files.local/mcp', enabled: true },
							toolName: 'fetch_file_from_url',
							args: { url: 'javascript:alert(1)' }
						})
					})
				});
				assert.equal(response.status, 403);
				const body = (await response.json()) as { error?: string };
				assert.match(body.error ?? '', /http or https/);
			} finally {
				delete fixtures.privateEnv.MCP_ENABLED;
			}
		});
		await t.test('an unknown tool call is answered with an error result', async (t) => {
			direct = true; llmProvider = 'openai-compatible';
			speechEnabled = false; messages.length = 0; spoken = []; turns.length = 0;
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{
				serverId: 'ha', serverName: 'Home Assistant', name: 'get_state',
				description: 'Read an entity state', inputSchema: { type: 'object' }
			}];
			mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }];

			let providerRound = 0;
			const round0 = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [
				{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_state', arguments: '{}' } },
				{ index: 1, id: 'call_2', type: 'function', function: { name: 'make_coffee', arguments: '{}' } }
			] } }] })}\n\n` + 'data: [DONE]\n\n';
			const round1 = `data: ${JSON.stringify({ choices: [{ delta: { content: 'Done.' } }] })}\n\n` + 'data: [DONE]\n\n';

			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/mcp/call') {
					return new Response(JSON.stringify({ toolName: 'get_state', content: 'ok', isError: false }), {
						headers: { 'Content-Type': 'application/json' }
					});
				}
				if (providerRound === 1) {
					const body = JSON.parse(String(init.body));
					const toolMessages = body.messages.filter((m: { role: string }) => m.role === 'tool');
					const unknown = toolMessages.find((m: { content: string }) =>
						String(m.content).includes('unknown tool')
					);
					assert.ok(unknown, 'the hallucinated tool gets an error result');
					assert.match(String(unknown.content), /make_coffee/);
				}
				const wire = providerRound === 0 ? round0 : round1;
				providerRound++;
				return new Response(new TextEncoder().encode(wire), { headers: { 'Content-Type': 'text/event-stream' } });
			});

			await sendCompanionMessage('Check it', [], hooks);
			assert.equal(chatStore.error, null);
			assert.equal(providerRound, 2, 'the model runs again after the mixed tool round');
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});
		await t.test('a command-line allowlist rejects node -e even though node is listed', async () => {
			fixtures.privateEnv.MCP_ENABLED = 'server';
			fixtures.privateEnv.MCP_STDIO_ALLOWED_COMMANDS = 'node ./.e2e-tmp/echo-server.mjs';
			const { POST: callPOST } = await server.ssrLoadModule('/src/routes/api/mcp/call/+server.ts');
			const response = await callPOST({
				request: new Request('http://localhost/api/mcp/call', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						server: { id: 'x', name: 'X', transport: 'stdio', command: 'node', args: ['-e', 'process.exit(0)'], enabled: true },
						toolName: 'echo',
						args: {}
					})
				})
			});
			assert.equal(response.status, 403);
			const body = (await response.json()) as { error?: string };
			assert.match(body.error ?? '', /not allowed/);
			delete fixtures.privateEnv.MCP_ENABLED;
			delete fixtures.privateEnv.MCP_STDIO_ALLOWED_COMMANDS;
		});
		await t.test('the MCP call route disables stdio without an allowlist', async () => {
			fixtures.privateEnv.MCP_ENABLED = 'server';
			const { POST: callPOST } = await server.ssrLoadModule('/src/routes/api/mcp/call/+server.ts');
			const response = await callPOST({
				request: new Request('http://localhost/api/mcp/call', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						server: { id: 'brave', name: 'Brave', transport: 'stdio', command: 'npx', args: [], enabled: true },
						toolName: 'search',
						args: {}
					})
				})
			});
			assert.equal(response.status, 403);
			const body = (await response.json()) as { error?: string };
			assert.match(body.error ?? '', /stdio is disabled/);
			delete fixtures.privateEnv.MCP_ENABLED;
		});
		await t.test('the tools route reports fail-closed stdio as a per-server error', async () => {
			fixtures.privateEnv.MCP_ENABLED = 'server';
			const { POST: toolsPOST } = await server.ssrLoadModule('/src/routes/api/mcp/tools/+server.ts');
			const response = await toolsPOST({
				request: new Request('http://localhost/api/mcp/tools', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						servers: [{ id: 'brave', name: 'Brave', transport: 'stdio', command: 'npx', args: [], enabled: true }]
					})
				})
			});
			assert.equal(response.status, 200);
			const body = (await response.json()) as {
				tools: unknown[];
				errors: Array<{ message: string }>;
			};
			assert.equal(body.tools.length, 0);
			assert.match(body.errors[0]?.message ?? '', /stdio is disabled/);
			delete fixtures.privateEnv.MCP_ENABLED;
		});
		await t.test('a server disabled mid-turn is not executed', async (t) => {
			direct = false; llmProvider = 'openai-compatible';
			speechEnabled = false; messages.length = 0; spoken = []; turns.length = 0;
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{
				serverId: 'ha', serverName: 'Home Assistant', name: 'get_state',
				description: 'Read an entity state', inputSchema: { type: 'object' }
			}];
			mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }];

			let providerRound = 0;
			let mcpCalls = 0;
			const toolCallWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_state', arguments: '{}' } }] } }] })}\n\n` + 'data: [DONE]\n\n';
			const answerWire = `data: ${JSON.stringify({ choices: [{ delta: { content: 'Done.' } }] })}\n\n` + 'data: [DONE]\n\n';

			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/chat') {
					if (providerRound === 1) {
						const body = JSON.parse(String(init.body));
						const toolMessage = body.messages.find((m: { role: string }) => m.role === 'tool');
						assert.match(toolMessage.content, /no enabled MCP server/);
					}
					return POST({ request: new Request('http://localhost/api/chat', init) });
				}
				if (url === '/api/mcp/call') {
					mcpCalls++;
					return new Response(JSON.stringify({ toolName: 'get_state', content: 'should not run', isError: false }), {
						headers: { 'Content-Type': 'application/json' }
					});
				}
				if (providerRound === 0) {
					// Disable the server after the tool snapshot was taken.
					mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: false }];
				}
				const wire = providerRound === 0 ? toolCallWire : answerWire;
				providerRound++;
				return new Response(new TextEncoder().encode(wire), { headers: { 'Content-Type': 'text/event-stream' } });
			});

			await sendCompanionMessage('Check it', [], hooks);
			assert.equal(chatStore.error, null);
			assert.equal(mcpCalls, 0, 'a disabled server is never contacted');
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});
		for (const [label, server, answer] of [
			['a declined confirmation skips the tool', {}, false],
			['an approved confirmation runs the tool', {}, true],
			['a server with ask-before-run off never prompts', { askBeforeRun: false }, false]
		] as const) {
			await t.test(label, async (t) => {
				direct = false; llmProvider = 'openai-compatible';
				speechEnabled = false; messages.length = 0; spoken = []; turns.length = 0;
				const mcp = fixtures.mcpStore;
				mcp.confirmations.length = 0;
				mcp.confirmAnswer = answer;
				(mcp as { hasActiveTools: boolean }).hasActiveTools = true;
				(mcp as { tools: unknown[] }).tools = [{
					serverId: 'ha', serverName: 'Home Assistant', name: 'unlock_door',
					description: 'Unlock a door', inputSchema: { type: 'object' }
				}];
				(mcp as { servers: unknown[] }).servers = [{
					id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true, ...server
				}];

				const prompts = !('askBeforeRun' in server);
				const runs = !prompts || answer;
				let providerRound = 0;
				let mcpCalls = 0;
				let toolResult = '';
				const toolCallWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'unlock_door', arguments: '{"door":"front"}' } }] } }] })}\n\n` + 'data: [DONE]\n\n';
				const answerWire = `data: ${JSON.stringify({ choices: [{ delta: { content: 'Done.' } }] })}\n\n` + 'data: [DONE]\n\n';

				t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
					if (url === '/api/mcp/call') {
						mcpCalls++;
						return new Response(JSON.stringify({ toolName: 'unlock_door', content: 'unlocked', isError: false }), {
							headers: { 'Content-Type': 'application/json' }
						});
					}
					if (url === '/api/chat') {
						if (providerRound === 1) {
							const body = JSON.parse(String(init.body));
							toolResult = body.messages.find((m: { role: string }) => m.role === 'tool')?.content ?? '';
						}
						return POST({ request: new Request('http://localhost/api/chat', init) });
					}
					const wire = providerRound === 0 ? toolCallWire : answerWire;
					providerRound++;
					return new Response(new TextEncoder().encode(wire), { headers: { 'Content-Type': 'text/event-stream' } });
				});

				await sendCompanionMessage('Open the front door', [], hooks);
				assert.equal(chatStore.error, null);
				assert.deepEqual(
					mcp.confirmations,
					prompts ? [{ serverName: 'Home Assistant', toolName: 'unlock_door', args: { door: 'front' } }] : []
				);
				assert.equal(mcpCalls, runs ? 1 : 0);
				assert.match(toolResult, runs ? /unlocked/ : /declined.*NOT executed/);
				assert.equal(providerRound, 2, 'the model answers after the tool round');
				mcp.confirmAnswer = true;
				(mcp as { hasActiveTools: boolean }).hasActiveTools = false;
				(mcp as { tools: unknown[] }).tools = [];
				(mcp as { servers: unknown[] }).servers = [];
			});
		}
		await t.test('tool errors are prefixed for the model', async (t) => {
			direct = false; llmProvider = 'openai-compatible';
			speechEnabled = false; messages.length = 0; spoken = []; turns.length = 0;
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{
				serverId: 'ha', serverName: 'Home Assistant', name: 'get_state',
				description: 'Read an entity state', inputSchema: { type: 'object' }
			}];
			mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }];

			let providerRound = 0;
			const toolCallWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_state', arguments: '{}' } }] } }] })}\n\n` + 'data: [DONE]\n\n';
			const answerWire = `data: ${JSON.stringify({ choices: [{ delta: { content: 'Done.' } }] })}\n\n` + 'data: [DONE]\n\n';

			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/chat') {
					if (providerRound === 1) {
						const body = JSON.parse(String(init.body));
						const toolMessage = body.messages.find((m: { role: string }) => m.role === 'tool');
						assert.equal(toolMessage.content, 'Error: sensor offline');
					}
					return POST({ request: new Request('http://localhost/api/chat', init) });
				}
				if (url === '/api/mcp/call') {
					return new Response(JSON.stringify({ toolName: 'get_state', content: 'sensor offline', isError: true }), {
						headers: { 'Content-Type': 'application/json' }
					});
				}
				const wire = providerRound === 0 ? toolCallWire : answerWire;
				providerRound++;
				return new Response(new TextEncoder().encode(wire), { headers: { 'Content-Type': 'text/event-stream' } });
			});

			await sendCompanionMessage('Check it', [], hooks);
			assert.equal(chatStore.error, null);
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});
		await t.test('injectResultsAsUser adds a user-side copy of the tool result', async (t) => {
			direct = false; llmProvider = 'openai-compatible';
			speechEnabled = false; messages.length = 0; spoken = []; turns.length = 0;
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{
				serverId: 'ha', serverName: 'Home Assistant', name: 'get_state',
				description: 'Read an entity state', inputSchema: { type: 'object' }
			}];
			mcp.servers = [{
				id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp',
				enabled: true, injectResultsAsUser: true
			}];

			let providerRound = 0;
			const toolCallWire = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_state', arguments: '{}' } }] } }] })}\n\n` + 'data: [DONE]\n\n';
			const answerWire = `data: ${JSON.stringify({ choices: [{ delta: { content: 'Done.' } }] })}\n\n` + 'data: [DONE]\n\n';

			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/chat') {
					if (providerRound === 1) {
						const body = JSON.parse(String(init.body));
						const injected = body.messages.some(
							(m: { role: string; content?: string }) =>
								m.role === 'user' && String(m.content).includes('21 degrees')
						);
						assert.ok(injected, 'the tool result is repeated as a user-side note');
					}
					return POST({ request: new Request('http://localhost/api/chat', init) });
				}
				if (url === '/api/mcp/call') {
					return new Response(JSON.stringify({ toolName: 'get_state', content: '21 degrees', isError: false }), {
						headers: { 'Content-Type': 'application/json' }
					});
				}
				const wire = providerRound === 0 ? toolCallWire : answerWire;
				providerRound++;
				return new Response(new TextEncoder().encode(wire), { headers: { 'Content-Type': 'text/event-stream' } });
			});

			await sendCompanionMessage('How warm is it?', [], hooks);
			assert.equal(chatStore.error, null);
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});

		const sse = (text: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
		// A stream that sends one chunk (if any) and then stalls, erroring only on abort like real fetch.
		const hangingStream = (signal: AbortSignal | null | undefined, first?: string) =>
			new Response(new ReadableStream({ start(controller) {
				if (first) controller.enqueue(new TextEncoder().encode(first));
				signal?.addEventListener('abort', () => controller.error(signal.reason));
			} }), { headers: { 'Content-Type': 'text/event-stream' } });
		const resetTurn = () => {
			messages.length = 0; spoken = []; turns.length = 0; thinking.length = 0;
			hints.length = 0; said.length = 0; cancels = 0; chatStore.error = null;
			fixtures.chatHintStore.hint = null;
			fixtures.chatDraftStore.draft = ''; fixtures.chatDraftStore.pending.length = 0;
		};

		await t.test('the direct transport rejects instead of resolving silently when the key is missing', async () => {
			direct = true;
			await assert.rejects(
				streamChat({ messages: [], provider: 'openai', model: 'm', systemPrompt: '' }, () => {}),
				/API key required/
			);
		});
		await t.test('a transport that throws before streaming still settles the turn', { timeout: 5000 }, async () => {
			direct = true; llmProvider = 'openai-compatible'; speechEnabled = true; resetTurn();
			const settings = fixtures.settingsStore;
			const original = settings.getProviderConfig;
			// A corrupted base URL makes the direct transport throw before it fetches.
			settings.getProviderConfig = () => ({ apiKey: 'test-key', baseUrl: 42 as unknown as string });
			try {
				await sendCompanionMessage('Hello', [], hooks);
			} finally {
				settings.getProviderConfig = original;
			}
			assert.equal(chatStore.isLoading, false);
			assert.ok(chatStore.error, 'the failure is surfaced');
			assert.equal(thinking.at(-1), false);
		});
		for (const transport of ['direct', 'hosted']) {
			await t.test(`${transport}: cancelActiveTurn stops the reply mid-stream`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = true; resetTurn();
				let typing = true;
				let firstChunk!: () => void;
				const gotChunk = new Promise<void>((resolve) => (firstChunk = resolve));
				t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
					const first = direct ? sse('Hello the') : `0:${JSON.stringify('Hello the')}\n`;
					setTimeout(firstChunk, 10);
					return hangingStream(init.signal, first);
				});
				const turn = sendCompanionMessage('Hello', [], { ...hooks, setTyping: (v: boolean) => { typing = v; } });
				await gotChunk;
				assert.equal(chatStore.isLoading, true);
				cancelActiveTurn();
				await turn;
				assert.equal(chatStore.isLoading, false);
				assert.equal(chatStore.error, null);
				assert.deepEqual(hints, ['Stopped']);
				assert.equal(typing, false);
				assert.equal(thinking.at(-1), false);
				assert.equal(cancels, 1, 'streaming speech is cancelled');
				assert.equal(turns.length, 0, 'the stopped turn is not processed');
				assert.deepEqual(said, []);
			});
		}
		await t.test('a stalled reply times out on its own', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => hangingStream(init.signal));
			await sendCompanionMessage('Hello', [], hooks, { stallTimeoutMs: 30 });
			assert.equal(chatStore.isLoading, false);
			assert.deepEqual(hints, ['Reply timed out']);
			// The next turn is not locked out
			t.mock.method(globalThis, 'fetch', async () => new Response(sse('Back again.') + 'data: [DONE]\n\n'));
			direct = true;
			await sendCompanionMessage('Hello?', [], hooks);
			assert.equal(latest, 'Back again.');
		});
		await t.test('a failed keepsake write still finalizes and speaks the reply', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'openai-compatible'; speechEnabled = true; resetTurn();
			const provider = speech.activeProvider;
			speech.activeProvider = 'elevenlabs';
			fixtures.keepImage = async () => { throw new Error('QuotaExceededError'); };
			t.mock.method(console, 'debug', () => {});
			t.mock.method(globalThis, 'fetch', async () => new Response(sse('What a view.') + 'data: [DONE]\n\n'));
			const image = { id: 'img-1', mimeType: 'image/png', base64: 'eA==', blob: new Blob(['x'], { type: 'image/png' }) };
			try {
				await sendCompanionMessage('Look', [image], hooks);
			} finally {
				speech.activeProvider = provider;
				fixtures.keepImage = async () => {};
			}
			assert.equal(chatStore.error, null);
			assert.equal(messages.at(-1)?.content, 'What a view.');
			assert.equal(latest, 'What a view.');
			assert.deepEqual(said, ['What a view.']);
			assert.equal(hints.length, 1);
		});
		for (const transport of ['direct', 'hosted']) {
			await t.test(`${transport}: a busy provider is retried and the reply still lands`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
				let upstream = 0;
				t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
					if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
					// Retry-After: 0 keeps the test instant and proves the header is honored
					if (upstream++ === 0) {
						return new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), {
							status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '0' }
						});
					}
					return new Response(sse('Sorry, I was busy.') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
				});
				await sendCompanionMessage('Hello', [], hooks);
				assert.equal(upstream, 2);
				assert.equal(chatStore.error, null);
				assert.equal(latest, 'Sorry, I was busy.');
				assert.equal(hints.length, 1);
				assert.match(hints[0], /retrying/i);
				assert.equal(fixtures.chatHintStore.hint, null, 'the retry toast clears once the reply lands');
			});
			await t.test(`${transport}: a rejected key fails once and the message bounces back to the composer`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
				let upstream = 0;
				t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
					if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
					upstream++;
					return new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
						status: 401, headers: { 'Content-Type': 'application/json' }
					});
				});
				const image = { id: 'img-1', mimeType: 'image/png', base64: 'eA==', blob: new Blob(['x'], { type: 'image/png' }) };
				await sendCompanionMessage('Remember this long message?', [image], hooks);
				assert.equal(upstream, 1);
				// Same readable message on both paths, not xsai's raw "Remote sent 401 response: {...}"
				assert.equal(chatStore.error, 'Invalid API key');
				assert.equal(messages.some((m) => m.role === 'user'), false, 'the failed bubble is taken back');
				assert.equal(fixtures.chatDraftStore.draft, 'Remember this long message?');
				assert.equal(fixtures.chatDraftStore.pending.length, 1);
			});
		}
		for (const transport of ['direct', 'hosted']) {
			const image = { id: 'img-v', mimeType: 'image/png', base64: 'eA==', blob: new Blob(['x'], { type: 'image/png' }) };
			// Every upstream body, in order, whichever transport carried it
			const upstreamBodies = (t: { mock: { method: (o: object, m: string, f: (...args: never[]) => unknown) => unknown } }, reply: (body: { model: string; messages: { role: string; content: unknown }[] }) => Response) => {
				const bodies: { model: string; messages: { role: string; content: unknown }[] }[] = [];
				t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
					if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
					const body = JSON.parse(String(init.body));
					bodies.push(body);
					return reply(body);
				});
				return bodies;
			};
			await t.test(`${transport}: a separate vision model describes the photo and the chat model gets text`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
				visionEnabled = true;
				let kept = 0;
				fixtures.keepImage = async () => { kept++; };
				const bodies = upstreamBodies(t, (body) => new Response(
					sse(body.model === 'vision-model' ? 'A grey cat on a windowsill.' : 'What a sweet cat!') + 'data: [DONE]\n\n',
					{ headers: { 'Content-Type': 'text/event-stream' } }
				));
				try {
					await sendCompanionMessage('Meet Miso', [image], hooks);
				} finally {
					visionEnabled = false;
					fixtures.keepImage = async () => {};
				}
				assert.equal(chatStore.error, null);
				assert.deepEqual(bodies.map((b) => b.model), ['vision-model', 'test-model']);
				const visionTurn = JSON.stringify(bodies[0].messages.at(-1));
				assert.match(visionTurn, /data:image\/png;base64,eA==/);
				assert.match(visionTurn, /Meet Miso/);
				const chatTurn = bodies[1].messages.at(-1);
				assert.equal(chatTurn?.content, 'Meet Miso\n\n[They showed you an image. What it shows: A grey cat on a windowsill.]');
				assert.doesNotMatch(JSON.stringify(bodies[1]), /base64/);
				assert.match(String(bodies[1].messages[0].content), /<being_shown>/);
				assert.equal(latest, 'What a sweet cat!');
				assert.equal(messages.at(-1)?.content, 'What a sweet cat!');
				assert.equal(kept, 1, 'the photo is still kept on the board');
			});
			await t.test(`${transport}: a failing vision model stops the turn and returns the photo`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
				visionEnabled = true;
				const bodies = upstreamBodies(t, () => new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), {
					status: 401, headers: { 'Content-Type': 'application/json' }
				}));
				try {
					await sendCompanionMessage('Meet Miso', [image], hooks);
				} finally {
					visionEnabled = false;
				}
				assert.deepEqual(bodies.map((b) => b.model), ['vision-model'], 'the chat model is never asked');
				assert.equal(chatStore.error, 'Vision model: Invalid API key');
				assert.equal(messages.length, 0);
				assert.equal(fixtures.chatDraftStore.draft, 'Meet Miso');
				assert.equal(fixtures.chatDraftStore.pending.length, 1);
			});
		}
		await t.test('a vision model with nothing picked never falls back to the chat model', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			visionEnabled = true;
			const model = visionSettings.activeModel;
			visionSettings.activeModel = '';
			let calls = 0;
			t.mock.method(globalThis, 'fetch', async () => { calls++; return new Response(''); });
			const image = { id: 'img-v', mimeType: 'image/png', base64: 'eA==', blob: new Blob(['x'], { type: 'image/png' }) };
			try {
				await sendCompanionMessage('Look', [image], hooks);
			} finally {
				visionEnabled = false;
				visionSettings.activeModel = model;
			}
			assert.equal(calls, 0);
			assert.match(chatStore.error ?? '', /Pick a vision model/);
			assert.equal(fixtures.chatDraftStore.pending.length, 1);
		});
		await t.test('text-only turns skip the vision model', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			visionEnabled = true;
			const models: string[] = [];
			t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
				models.push(JSON.parse(String(init.body)).model);
				return new Response(sse('Hi!') + 'data: [DONE]\n\n');
			});
			try {
				await sendCompanionMessage('Hello', [], hooks);
			} finally {
				visionEnabled = false;
			}
			assert.deepEqual(models, ['test-model']);
		});
		await t.test('route errors without a transient flag are not retried; bare gateway errors are', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			let calls = 0;
			t.mock.method(globalThis, 'fetch', async () => {
				calls++;
				return new Response('{"error":"Model is required"}', { status: 500, headers: { 'Content-Type': 'application/json' } });
			});
			await sendCompanionMessage('Hello', [], hooks);
			assert.equal(calls, 1, 'our own route errors are final');
			assert.equal(chatStore.error, 'Model is required');

			resetTurn(); calls = 0;
			t.mock.method(globalThis, 'fetch', async () => {
				if (calls++ === 0) return new Response('<html>502 Bad Gateway</html>', { status: 502, headers: { 'Retry-After': '0' } });
				return new Response('0:"Back."\n', { headers: { 'Content-Type': 'text/event-stream' } });
			});
			await sendCompanionMessage('Hello', [], hooks);
			assert.equal(calls, 2, 'a gateway page is retried');
			assert.equal(chatStore.error, null);
		});
		await t.test('a reply that drops mid-stream is not retried and stays on screen', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			t.mock.method(console, 'error', () => {});
			let upstream = 0;
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
				upstream++;
				return new Response(new ReadableStream({ start(controller) {
					controller.enqueue(new TextEncoder().encode(sse('Half a thou')));
					// Drop the connection after the text has reached the client
					setTimeout(() => controller.error(new TypeError('terminated')), 50);
				} }), { headers: { 'Content-Type': 'text/event-stream' } });
			});
			await sendCompanionMessage('Hello', [], hooks);
			assert.equal(upstream, 1);
			assert.ok(chatStore.error);
			assert.equal(messages[0]?.content, 'Hello', 'the answered question stays put');
			assert.equal(fixtures.chatDraftStore.draft, '');
		});
		await t.test('a draft typed during the failed turn is not overwritten', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			t.mock.method(globalThis, 'fetch', async () => new Response('{}', { status: 400 }));
			fixtures.chatDraftStore.draft = 'my next thought';
			await sendCompanionMessage('Hello', [], hooks);
			assert.equal(fixtures.chatDraftStore.draft, 'my next thought');
			assert.equal(messages[0]?.content, 'Hello');
		});
		// DeepSeek thinking mode treats assistant messages after the last user
		// message as the turn in progress and 400s without their reasoning (#288).
		for (const transport of ['direct', 'hosted']) {
			await t.test(`${transport}: a reminder turn ends the request on a user message`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = true; resetTurn();
				chatStore.addMessage('user', 'Remind me in a minute');
				chatStore.addMessage('assistant', 'Sure, one minute.');
				let sent: { role: string; content: unknown }[] = [];
				t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
					if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
					sent = JSON.parse(String(init.body)).messages;
					return new Response(sse('Time is up!') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
				});
				await sendCompanionMessage('REMINDER TRIGGERED: "stretch"', [], hooks, { systemEvent: true });
				assert.equal(chatStore.error, null);
				assert.equal(sent.at(-1)?.role, 'user');
				assert.equal(sent.at(-2)?.content, 'Sure, one minute.');
				assert.match(String(sent[0].content), /REMINDER TRIGGERED: "stretch"/);
				// The nudge is request-only; the visible chat gets no user bubble
				assert.deepEqual(messages.map((m) => m.role), ['user', 'assistant', 'assistant']);
				assert.equal(latest, 'Time is up!');
			});
			await t.test(`${transport}: reasoning from a tool round is passed back to the next round`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
				const mcp = fixtures.mcpStore as { hasActiveTools: boolean; tools: unknown[]; servers: unknown[] };
				mcp.hasActiveTools = true;
				mcp.tools = [{ serverId: 'ha', serverName: 'Home Assistant', name: 'get_state', description: 'Read', inputSchema: { type: 'object' } }];
				mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }];
				const delta = (d: object) => `data: ${JSON.stringify({ choices: [{ delta: d }] })}\n\n`;
				const call = delta({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'get_state', arguments: '{}' } }] });
				// Thinking that produced text, thinking that produced nothing (the
				// field still arrives, empty), and a provider with no reasoning at all.
				for (const [reasoning, expected] of [
					[delta({ role: 'assistant', content: null, reasoning_content: '' }) + delta({ reasoning_content: 'Check the ' }) + delta({ reasoning_content: 'sensor.' }), 'Check the sensor.'],
					[delta({ role: 'assistant', content: null, reasoning_content: '' }), ''],
					[delta({ role: 'assistant', content: '', reasoning: 'Ask the ' }) + delta({ content: '', reasoning: 'sensor.' }), 'Ask the sensor.'],
					['', undefined]
				] as const) {
					resetTurn();
					const bodies: { messages: { role: string; reasoning_content?: string }[] }[] = [];
					t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
						if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
						if (url === '/api/mcp/call') {
							return new Response(JSON.stringify({ toolName: 'get_state', content: 'ok', isError: false }), { headers: { 'Content-Type': 'application/json' } });
						}
						bodies.push(JSON.parse(String(init.body)));
						const wire = bodies.length === 1 ? reasoning + call : sse('All good.');
						return new Response(wire + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
					});
					await sendCompanionMessage('Is the sensor on?', [], hooks);
					assert.equal(chatStore.error, null);
					assert.equal(bodies.length, 2);
					const toolTurn = bodies[1].messages.find((m) => m.role === 'assistant');
					assert.equal(toolTurn?.reasoning_content, expected);
					// Providers that never sent reasoning must not get the field back
					assert.equal('reasoning_content' in (toolTurn ?? {}), expected !== undefined);
					assert.equal(latest, 'All good.');
				}
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
			});
			// DeepSeek streams reasoning_content; Ollama and OpenRouter stream reasoning
			for (const field of ['reasoning_content', 'reasoning']) await t.test(`${transport}: a model that is still thinking (${field}) does not stall out`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
				const think = `data: ${JSON.stringify({ choices: [{ delta: { [field]: 'hmm ' } }] })}\n\n`;
				t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
					if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
					const encoder = new TextEncoder();
					return new Response(new ReadableStream({ async start(controller) {
						// Thinks for 5x the stall limit before the first visible word
						for (let i = 0; i < 10; i++) {
							controller.enqueue(encoder.encode(think));
							await new Promise((r) => setTimeout(r, 15));
						}
						controller.enqueue(encoder.encode(sse('Done thinking.') + 'data: [DONE]\n\n'));
						controller.close();
					} }), { headers: { 'Content-Type': 'text/event-stream' } });
				});
				await sendCompanionMessage('Hard question', [], hooks, { stallTimeoutMs: 30 });
				assert.deepEqual(hints, []);
				assert.equal(chatStore.error, null);
				assert.equal(latest, 'Done thinking.');
			});
		}
		// A provider can fail inside a 200 stream: Anthropic sends an error event,
		// OpenRouter a chunk with a top-level error and finish_reason "error".
		const openRouterError = (code: number, message: string) =>
			`data: ${JSON.stringify({ id: 'x', error: { code, message }, choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }] })}\n\ndata: [DONE]\n\n`;
		const anthropicError = (type: string, message: string) =>
			'event: message_start\ndata: {"type":"message_start","message":{}}\n\n' +
			`event: error\ndata: ${JSON.stringify({ type: 'error', error: { type, message } })}\n\n`;
		const cancelOnRetry = (t: { mock: { method: (o: object, m: string, f: (hint: string) => void) => unknown } }) =>
			t.mock.method(fixtures.chatHintStore, 'showHint', (hint: string) => {
				hints.push(hint);
				// The retry was scheduled; stop instead of waiting out the backoff
				if (/retrying/i.test(hint)) cancelActiveTurn();
			});
		for (const transport of ['direct', 'hosted']) {
			await t.test(`${transport}: an error inside the stream is retried when it is temporary`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
				let upstream = 0;
				t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
					if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
					upstream++;
					return new Response(openRouterError(502, 'Provider returned error'), { headers: { 'Content-Type': 'text/event-stream' } });
				});
				t.mock.method(console, 'error', () => {});
				cancelOnRetry(t);
				await sendCompanionMessage('Hello', [], hooks);
				assert.equal(upstream, 1);
				assert.match(hints[0] ?? '', /retrying/i);
				assert.equal(turns.length, 0, 'no fallback reply is processed');
			});
			await t.test(`${transport}: a final error inside the stream bounces the message back`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = true; resetTurn();
				const provider = speech.activeProvider;
				speech.activeProvider = 'elevenlabs';
				let upstream = 0;
				t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
					if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
					upstream++;
					return new Response(openRouterError(400, 'Context length exceeded'), { headers: { 'Content-Type': 'text/event-stream' } });
				});
				t.mock.method(console, 'error', () => {});
				try {
					await sendCompanionMessage('Hello', [], hooks);
				} finally {
					speech.activeProvider = provider;
				}
				assert.equal(upstream, 1);
				assert.equal(chatStore.error, 'Context length exceeded');
				assert.equal(turns.length, 0);
				assert.deepEqual(said, []);
				assert.equal(fixtures.chatDraftStore.draft, 'Hello');
			});
			await t.test(`${transport}: an empty reply is an error, but a speech-tool-only reply is not`, { timeout: 5000 }, async (t) => {
				direct = transport === 'direct'; llmProvider = 'openai-compatible'; speechEnabled = true; resetTurn();
				t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
					if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
					return new Response('data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
				});
				await sendCompanionMessage('Hello', [], hooks);
				assert.ok(chatStore.error);
				assert.equal(turns.length, 0);
				assert.equal(spoken.length, 0);
				assert.equal(fixtures.chatDraftStore.draft, 'Hello');

				resetTurn();
				const args = JSON.stringify({ text: 'Hi there.', language: 'en' });
				const toolOnly = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_0', type: 'function', function: { name: 'speak_segment', arguments: args } }] } }] })}\n\ndata: [DONE]\n\n`;
				t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
					if (url === '/api/chat') return POST({ request: new Request('http://localhost/api/chat', init) });
					return new Response(toolOnly, { headers: { 'Content-Type': 'text/event-stream' } });
				});
				await sendCompanionMessage('Hello', [], hooks);
				assert.equal(chatStore.error, null);
				assert.equal(latest, 'Hi there.');
				assert.deepEqual(spoken.map((s) => s.text), ['Hi there.']);
			});
		}
		await t.test('direct: an Anthropic overloaded error event is retried', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'anthropic'; speechEnabled = false; resetTurn();
			let upstream = 0;
			t.mock.method(globalThis, 'fetch', async () => {
				upstream++;
				return new Response(anthropicError('overloaded_error', 'Overloaded'), { headers: { 'Content-Type': 'text/event-stream' } });
			});
			cancelOnRetry(t);
			await sendCompanionMessage('Hello', [], hooks);
			assert.equal(upstream, 1);
			assert.match(hints[0] ?? '', /retrying/i);
			assert.equal(turns.length, 0);
		});
		await t.test('direct: an Anthropic invalid request error event fails once', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'anthropic'; speechEnabled = false; resetTurn();
			let upstream = 0;
			t.mock.method(globalThis, 'fetch', async () => {
				upstream++;
				return new Response(anthropicError('invalid_request_error', 'Prompt is too long'), { headers: { 'Content-Type': 'text/event-stream' } });
			});
			await sendCompanionMessage('Hello', [], hooks);
			assert.equal(upstream, 1);
			assert.equal(chatStore.error, 'Prompt is too long');
			assert.equal(fixtures.chatDraftStore.draft, 'Hello');
		});
		await t.test('Stop during post-processing still leaves the cleaned reply on screen', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			t.mock.method(globalThis, 'fetch', async () => new Response(sse('<think>plan</think>Hello there!' + state) + 'data: [DONE]\n\n'));
			// Without the OmniVoice display cleaner the live bubble holds the raw stream
			const provider = speech.activeProvider;
			speech.activeProvider = 'elevenlabs';
			const original = fixtures.processCompanionTurn;
			let processing!: () => void;
			const started = new Promise<void>((resolve) => (processing = resolve));
			fixtures.processCompanionTurn = () => { processing(); return new Promise(() => {}); };
			try {
				const turn = sendCompanionMessage('Hello', [], hooks);
				await started;
				cancelActiveTurn();
				await turn;
			} finally {
				fixtures.processCompanionTurn = original;
				speech.activeProvider = provider;
			}
			assert.deepEqual(hints, ['Stopped']);
			assert.equal(messages.at(-1)?.content, 'Hello there!');
		});
		await t.test('Stop declines a tool confirmation the user never answered', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as unknown as {
				hasActiveTools: boolean; tools: unknown[]; servers: unknown[];
				confirmToolCall: (request: unknown, signal?: AbortSignal) => Promise<boolean>;
			};
			mcp.hasActiveTools = true;
			mcp.tools = [{ serverId: 'ha', serverName: 'Home Assistant', name: 'turn_on', description: 'Switch on', inputSchema: { type: 'object' } }];
			mcp.servers = [{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }];
			const call = `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'turn_on', arguments: '{}' } }] } }] })}\n\ndata: [DONE]\n\n`;
			t.mock.method(globalThis, 'fetch', async () => new Response(call, { headers: { 'Content-Type': 'text/event-stream' } }));
			const confirm = mcp.confirmToolCall;
			let asked!: (signal?: AbortSignal) => void;
			const askedFor = new Promise<AbortSignal | undefined>((resolve) => (asked = resolve));
			mcp.confirmToolCall = (_request, signal) => { asked(signal); return new Promise(() => {}); };
			try {
				const turn = sendCompanionMessage('Turn on the lamp', [], hooks);
				const signal = await askedFor;
				assert.equal(signal?.aborted, false);
				cancelActiveTurn();
				await turn;
				assert.equal(signal?.aborted, true, 'the dialog is tied to the turn that asked');
			} finally {
				mcp.confirmToolCall = confirm;
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
			}
		});
		await t.test('a voice transcript that arrives mid-reply lands in the composer', async (t) => {
			resetTurn();
			let calls = 0;
			t.mock.method(globalThis, 'fetch', async () => { calls++; return new Response(''); });
			chatStore.isLoading = true;
			try {
				await sendCompanionMessage('turn the lights off', [], hooks);
				assert.equal(fixtures.chatDraftStore.draft, 'turn the lights off');
				fixtures.chatDraftStore.draft = 'and';
				await sendCompanionMessage('the fan', [], hooks);
				assert.equal(fixtures.chatDraftStore.draft, 'and the fan');
				// A reminder firing mid-reply stays silent
				await sendCompanionMessage('REMINDER TRIGGERED: "stretch"', [], hooks, { systemEvent: true });
				assert.equal(fixtures.chatDraftStore.draft, 'and the fan');
			} finally {
				chatStore.isLoading = false;
			}
			assert.equal(calls, 0);
			assert.equal(messages.length, 0);
		});
		await t.test('a send with chat disabled keeps the text and photos in the composer', async () => {
			resetTurn();
			chatEnabled = false;
			const image = { id: 'img-d', mimeType: 'image/png', base64: 'eA==', blob: new Blob(['x'], { type: 'image/png' }) };
			try {
				await sendCompanionMessage('Look at this', [image], hooks);
			} finally {
				chatEnabled = true;
			}
			assert.match(chatStore.error ?? '', /Chat is disabled/);
			assert.equal(fixtures.chatDraftStore.draft, 'Look at this');
			assert.equal(fixtures.chatDraftStore.pending.length, 1);
			assert.equal(messages.length, 0);
		});
		await t.test('a missing image_search is recovered with a query-only JSON call', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const server = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [server];
			mcp.servers = [server];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'searxng_image_search', description: 'Search pictures', inputSchema: { type: 'object', properties: { query: {}, pageno: {} } } }];
			mcp.hasActiveTools = true;
			let providerCalls = 0;
			let mcpArgs: Record<string, unknown> | null = null;
			let resolveMcpCall: (() => void) | undefined;
			const mcpCall = new Promise<void>((resolve) => { resolveMcpCall = resolve; });
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/mcp/call') {
					mcpArgs = JSON.parse(String(init.body)).args;
					resolveMcpCall?.();
					return new Response(JSON.stringify({ toolName: 'searxng_image_search', isError: false, content: JSON.stringify({ results: [{ title: 'Cat', url: 'https://x/cat', img_src: 'https://x/cat.jpg', source: 'x' }] }) }), { headers: { 'Content-Type': 'application/json' } });
				}
				assert.equal(url, '/api/chat');
				providerCalls++;
				const text = providerCalls === 1
					? 'Sure!\n```json\n{"mood_change":{"emotion":"happy"}}\n```'
					: '{"image_search":"Katzen","image_page":2}';
				return new Response(`0:${JSON.stringify(text)}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
			});
			try {
				await sendCompanionMessage('Zeig mir Bilder von Katzen.', [], hooks);
				await mcpCall;
				assert.equal(providerCalls, 2, 'the recovery call runs once');
				assert.deepEqual(mcpArgs, { query: 'Katzen' });
			} finally {
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
		});

		await t.test('picture search tools are not offered to the model', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [
				{ serverId: 'search', serverName: 'Search', name: 'searxng_image_search', description: 'Search pictures', inputSchema: { type: 'object', properties: { query: {} } } },
				{ serverId: 'search', serverName: 'Search', name: 'searxng_web_search', description: 'Search the web', inputSchema: { type: 'object', properties: { query: {}, categories: {}, response_format: {} } } },
				{ serverId: 'ha', serverName: 'Home Assistant', name: 'get_state', description: 'Read an entity state', inputSchema: { type: 'object' } }
			];
			mcp.servers = [
				{ id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true },
				{ id: 'ha', name: 'Home Assistant', transport: 'http', url: 'http://ha.local/api/mcp', enabled: true }
			];
			let offered: string[] = [];
			t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
				const body = JSON.parse(String(init.body));
				offered = (body.tools ?? []).map((tool: { function?: { name?: string }; name?: string }) => tool.function?.name ?? tool.name);
				return new Response(sse('Hello!'), { headers: { 'Content-Type': 'text/event-stream' } });
			});
			await sendCompanionMessage('Hello', [], hooks);
			assert.ok(offered.includes('get_state'), 'non-picture MCP tools stay callable');
			assert.ok(offered.includes('searxng_web_search'), 'general web search stays callable');
			assert.ok(!offered.includes('searxng_image_search'), 'the app-managed picture tool is not offered');
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});

		await t.test('a picture turn hides the selected general search tool too', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				hasActiveTools: boolean;
				tools: unknown[];
				servers: unknown[];
			};
			mcp.hasActiveTools = true;
			mcp.tools = [
				{ serverId: 'search', serverName: 'Search', name: 'searxng_web_search', description: 'Search the web', inputSchema: { type: 'object', properties: { query: {}, categories: {}, response_format: {} } } }
			];
			mcp.servers = [
				{ id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true }
			];
			let offered: string[] = [];
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/mcp/call') {
					return new Response(JSON.stringify({ isError: false, content: JSON.stringify({ results: [{ title: 'Cat', url: 'https://x/cat', img_src: 'https://x/cat.jpg', source: 'x' }] }) }), { headers: { 'Content-Type': 'application/json' } });
				}
				const body = JSON.parse(String(init.body));
				offered = (body.tools ?? []).map((tool: { function?: { name?: string }; name?: string }) => tool.function?.name ?? tool.name);
				return new Response(sse('Sure!\n```json\n{"image_search":"cats"}\n```'), { headers: { 'Content-Type': 'text/event-stream' } });
			});
			await sendCompanionMessage('Zeig mir Bilder von Katzen', [], hooks);
			assert.ok(!offered.includes('searxng_web_search'), 'the app searches on a picture turn');
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = [];
		});

		await t.test('an image_page without a query reports an explained error', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const serverConfig = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [serverConfig];
			mcp.servers = [serverConfig];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'searxng_image_search', description: 'Search pictures', inputSchema: { type: 'object', properties: { query: {} } } }];
			mcp.hasActiveTools = true;
			let mcpCalls = 0;
			const reply = 'Sure!\n```json\n{"image_page":2}\n```';
			t.mock.method(globalThis, 'fetch', async (url: string) => {
				if (url === '/api/mcp/call') {
					mcpCalls++;
					return new Response(JSON.stringify({ isError: false, content: '[]' }), { headers: { 'Content-Type': 'application/json' } });
				}
				return new Response(`0:${JSON.stringify(reply)}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
			});
			const events: Array<{ type: string; code?: string }> = [];
			const { onImageShowEvent } = await server.ssrLoadModule('/src/lib/services/image-search/events.ts');
			const stop = onImageShowEvent((event: { type: string; code?: string }) => events.push(event));
			try {
				await sendCompanionMessage('zeig mir noch mehr Bilder', [], hooks);
			} finally {
				stop();
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
			assert.equal(mcpCalls, 0, 'no picture tool call');
			assert.ok(events.some((e) => e.type === 'error' && e.code === 'empty_query'), 'the panel gets an explained error');
		});

		await t.test('a picture request without a model query falls back to the user subject', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const serverConfig = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [serverConfig];
			mcp.servers = [serverConfig];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'searxng_image_search', description: 'Search pictures', inputSchema: { type: 'object', properties: { query: {} } } }];
			mcp.hasActiveTools = true;
			let providerCalls = 0;
			let mcpArgs: Record<string, unknown> | null = null;
			const reply = 'Sure!\n```json\n{"image_page":2}\n```';
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/mcp/call') {
					mcpArgs = JSON.parse(String(init.body)).args;
					return new Response(JSON.stringify({ isError: false, content: '[]' }), { headers: { 'Content-Type': 'application/json' } });
				}
				assert.equal(url, '/api/chat');
				providerCalls++;
				if (providerCalls === 1) {
					return new Response(`0:${JSON.stringify(reply)}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
				}
				// The query-recovery call gets nothing usable, so the app falls back.
				return new Response('', { headers: { 'Content-Type': 'application/json' } });
			});
			try {
				await sendCompanionMessage('zeig mir Bilder von herbstlichen Berglandschaften im Morgennebel', [], hooks);
			} finally {
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
			assert.equal(providerCalls, 2, 'the chat turn and the recovery call ran');
			assert.deepEqual(mcpArgs, { query: 'herbstlichen Berglandschaften im Morgennebel' });
		});

		await t.test('an unrelated show-me request never runs the picture recovery', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const serverConfig = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [serverConfig];
			mcp.servers = [serverConfig];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'searxng_image_search', description: 'Search pictures', inputSchema: { type: 'object', properties: { query: {} } } }];
			mcp.hasActiveTools = true;
			let providerCalls = 0;
			let mcpCalls = 0;
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/mcp/call') {
					mcpCalls++;
					return new Response(JSON.stringify({ isError: false, content: '[]' }), { headers: { 'Content-Type': 'application/json' } });
				}
				providerCalls++;
				if (providerCalls === 1) {
					return new Response(`0:${JSON.stringify('Sure!\n```json\n{"mood_change":{"emotion":"happy"}}\n```')}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
				}
				// A recovery call must not happen; hang so a regression times out.
				return new Promise((_, reject) => {
					init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
				});
			});
			const events: Array<{ type: string }> = [];
			const { onImageShowEvent } = await server.ssrLoadModule('/src/lib/services/image-search/events.ts');
			const stop = onImageShowEvent((event: { type: string }) => events.push(event));
			try {
				await sendCompanionMessage('Show me the code', [], hooks, { imageRecoveryTimeoutMs: 20 });
			} finally {
				stop();
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
			assert.equal(providerCalls, 1, 'no picture recovery for a bare "show me" request');
			assert.equal(mcpCalls, 0, 'no picture search');
			assert.deepEqual(events, [], 'no popup or error for an unrelated request');
		});

		await t.test('a failed recovery never searches for the user\'s words', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const serverConfig = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [serverConfig];
			mcp.servers = [serverConfig];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'searxng_image_search', description: 'Search pictures', inputSchema: { type: 'object', properties: { query: {} } } }];
			mcp.hasActiveTools = true;
			let providerCalls = 0;
			let mcpCalls = 0;
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/mcp/call') {
					mcpCalls++;
					return new Response(JSON.stringify({ isError: false, content: '[]' }), { headers: { 'Content-Type': 'application/json' } });
				}
				providerCalls++;
				if (providerCalls === 1) {
					// The model mentions pictures but forgets the query field.
					const reply = 'Ich zeige dir gleich ein paar Bilder.\n```json\n{"mood_change":{"emotion":"happy"}}\n```';
					return new Response(`0:${JSON.stringify(reply)}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
				}
				return new Promise((_, reject) => {
					init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
				});
			});
			const events: Array<{ type: string }> = [];
			const { onImageShowEvent } = await server.ssrLoadModule('/src/lib/services/image-search/events.ts');
			const stop = onImageShowEvent((event: { type: string }) => events.push(event));
			try {
				// Not an explicit picture request: the failed recovery must not
				// turn "zeig mir das mal" into a search.
				await sendCompanionMessage('zeig mir das mal', [], hooks, { imageRecoveryTimeoutMs: 20 });
			} finally {
				stop();
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
			assert.equal(providerCalls, 2, 'the model mentioned pictures, so recovery ran');
			assert.equal(mcpCalls, 0, 'the fallback must not search the user\'s words');
			assert.deepEqual(events, [], 'no popup for an implicit request');
		});

		await t.test('a hanging recovery times out and falls back to the user subject', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const serverConfig = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [serverConfig];
			mcp.servers = [serverConfig];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'searxng_image_search', description: 'Search pictures', inputSchema: { type: 'object', properties: { query: {} } } }];
			mcp.hasActiveTools = true;
			let providerCalls = 0;
			let mcpArgs: Record<string, unknown> | null = null;
			let resolveMcpCall: (() => void) | undefined;
			const mcpCall = new Promise<void>((resolve) => { resolveMcpCall = resolve; });
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/mcp/call') {
					mcpArgs = JSON.parse(String(init.body)).args;
					resolveMcpCall?.();
					return new Response(JSON.stringify({ isError: false, content: '[]' }), { headers: { 'Content-Type': 'application/json' } });
				}
				assert.equal(url, '/api/chat');
				providerCalls++;
				if (providerCalls === 1) {
					return new Response(`0:${JSON.stringify('Sure!\n```json\n{"mood_change":{"emotion":"happy"}}\n```')}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
				}
				return new Promise((_, reject) => {
					init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
				});
			});
			try {
				await sendCompanionMessage('Zeig mir Bilder von Katzen', [], hooks, { imageRecoveryTimeoutMs: 20 });
				await mcpCall;
				assert.equal(providerCalls, 2, 'the recovery call was attempted');
				assert.deepEqual(mcpArgs, { query: 'Katzen' }, 'the fallback still searches');
			} finally {
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
		});

		await t.test('a picture request without a configured tool skips recovery', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const serverConfig = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [serverConfig];
			mcp.servers = [serverConfig];
			mcp.tools = [];
			mcp.hasActiveTools = false;
			let providerCalls = 0;
			t.mock.method(globalThis, 'fetch', async (url: string) => {
				assert.equal(url, '/api/chat');
				providerCalls++;
				return new Response(`0:${JSON.stringify('Sure!\n```json\n{"mood_change":{"emotion":"happy"}}\n```')}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
			});
			const events: Array<{ type: string; code?: string }> = [];
			const { onImageShowEvent } = await server.ssrLoadModule('/src/lib/services/image-search/events.ts');
			const stop = onImageShowEvent((event: { type: string; code?: string }) => events.push(event));
			try {
				await sendCompanionMessage('Zeig mir Bilder von Katzen', [], hooks);
			} finally {
				stop();
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
			assert.equal(providerCalls, 1, 'no recovery call without a tool');
			assert.ok(events.some((event) => event.type === 'error' && event.code === 'no_tool'));
		});

		await t.test('a repeated picture request stays on page one for non-paging tools', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const serverConfig = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [serverConfig];
			mcp.servers = [serverConfig];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'search_photos', description: 'Search stock photos', inputSchema: { type: 'object', properties: { query: {} } } }];
			mcp.hasActiveTools = true;
			let mcpArgs: Record<string, unknown> | null = null;
			let resolveMcpCall: (() => void) | undefined;
			const mcpCall = new Promise<void>((resolve) => { resolveMcpCall = resolve; });
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/mcp/call') {
					mcpArgs = JSON.parse(String(init.body)).args;
					resolveMcpCall?.();
					return new Response(JSON.stringify({ isError: false, content: JSON.stringify({ results: [{ title: 'Cat', url: 'https://x/cat', img_src: 'https://x/cat.jpg', source: 'x' }] }) }), { headers: { 'Content-Type': 'application/json' } });
				}
				assert.equal(url, '/api/chat');
				const reply = 'Sure!\n```json\n{"image_search":"Katzen","image_page":2}\n```';
				return new Response(`0:${JSON.stringify(reply)}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
			});
			try {
				await sendCompanionMessage('Zeig mir noch mal die Kätzchenbilder', [], hooks);
				await mcpCall;
				assert.deepEqual(mcpArgs, { query: 'Katzen' }, 'repeat requests must not advance the page');
			} finally {
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
		});

		await t.test('a "more" request for a non-paging tool keeps the shown pictures', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const serverConfig = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [serverConfig];
			mcp.servers = [serverConfig];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'search_photos', description: 'Search stock photos', inputSchema: { type: 'object', properties: { query: {} } } }];
			mcp.hasActiveTools = true;
			const store = fixtures.imageSearchStore as Record<string, unknown>;
			store.isOpen = true;
			store.results = [{ title: 'Cat', url: 'https://x/cat.jpg', thumbnail: 'https://x/cat.jpg', source: 'x' }];
			store.currentQuery = 'Katzen';
			store.currentPage = 1;
			let mcpCalls = 0;
			t.mock.method(globalThis, 'fetch', async (url: string) => {
				if (url === '/api/mcp/call') {
					mcpCalls++;
					return new Response(JSON.stringify({ isError: false, content: '[]' }), { headers: { 'Content-Type': 'application/json' } });
				}
				assert.equal(url, '/api/chat');
				const reply = 'Sure!\n```json\n{"image_search":"Katzen","image_page":2}\n```';
				return new Response(`0:${JSON.stringify(reply)}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
			});
			const { onImageShowEvent } = await server.ssrLoadModule('/src/lib/services/image-search/events.ts');
			const events: string[] = [];
			let resolveNotice: (() => void) | undefined;
			const notice = new Promise<void>((resolve) => { resolveNotice = resolve; });
			const stop = onImageShowEvent((event: { type: string }) => {
				events.push(event.type);
				if (event.type === 'notice') resolveNotice?.();
			});
			try {
				await sendCompanionMessage('Zeig mir noch mehr Kätzchenbilder', [], hooks);
				await notice;
				assert.deepEqual(events, ['loading', 'notice'], 'the limit is explained next to the pictures');
				assert.equal(mcpCalls, 0, 'a non-paging tool is never asked for page two');
			} finally {
				stop();
				store.isOpen = false; store.results = []; store.currentQuery = ''; store.currentPage = 1;
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
		});

		await t.test('a "more" request without shown pictures searches page one', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const serverConfig = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [serverConfig];
			mcp.servers = [serverConfig];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'search_photos', description: 'Search stock photos', inputSchema: { type: 'object', properties: { query: {} } } }];
			mcp.hasActiveTools = true;
			let mcpArgs: Record<string, unknown> | null = null;
			let resolveMcpCall: (() => void) | undefined;
			const mcpCall = new Promise<void>((resolve) => { resolveMcpCall = resolve; });
			t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
				if (url === '/api/mcp/call') {
					mcpArgs = JSON.parse(String(init.body)).args;
					resolveMcpCall?.();
					return new Response(JSON.stringify({ isError: false, content: JSON.stringify({ results: [{ title: 'Cat', url: 'https://x/cat', img_src: 'https://x/cat.jpg', source: 'x' }] }) }), { headers: { 'Content-Type': 'application/json' } });
				}
				assert.equal(url, '/api/chat');
				const reply = 'Sure!\n```json\n{"image_search":"Katzen","image_page":2}\n```';
				return new Response(`0:${JSON.stringify(reply)}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
			});
			try {
				await sendCompanionMessage('Zeig mir noch mehr Kätzchenbilder', [], hooks);
				await mcpCall;
				assert.deepEqual(mcpArgs, { query: 'Katzen' }, 'nothing is on screen, so the subject is searched from page one');
			} finally {
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
		});

		await t.test('close_images wins over a simultaneous image_search', { timeout: 5000 }, async (t) => {
			direct = false; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
			};
			const serverConfig = { id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true };
			mcp.serverEnabled = true;
			mcp.enabledServers = [serverConfig];
			mcp.servers = [serverConfig];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'searxng_image_search', description: 'Search pictures', inputSchema: { type: 'object', properties: { query: {} } } }];
			mcp.hasActiveTools = true;
			let mcpCalls = 0;
			const reply = '```json\n{"image_search":"cats","close_images":true}\n```';
			t.mock.method(globalThis, 'fetch', async (url: string) => {
				if (url === '/api/mcp/call') {
					mcpCalls++;
					return new Response(JSON.stringify({ isError: false, content: '[]' }), { headers: { 'Content-Type': 'application/json' } });
				}
				return new Response(`0:${JSON.stringify(reply)}\n`, { headers: { 'Content-Type': 'text/event-stream' } });
			});
			const events: Array<{ type: string }> = [];
			const { onImageShowEvent } = await server.ssrLoadModule('/src/lib/services/image-search/events.ts');
			const stop = onImageShowEvent((event: { type: string }) => events.push(event));
			try {
				await sendCompanionMessage('close the pictures', [], hooks);
			} finally {
				stop();
				mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.enabledServers = []; mcp.serverEnabled = false;
			}
			assert.equal(mcpCalls, 0, 'a close request must not start a search');
			assert.ok(events.some((e) => e.type === 'close'), 'the popup receives the close');
		});
		await t.test('tool discovery finishes before the prompt is built', { timeout: 5000 }, async (t) => {
			direct = true; llmProvider = 'openai-compatible'; speechEnabled = false; resetTurn();
			const mcp = fixtures.mcpStore as {
				serverEnabled: boolean;
				enabledServers: unknown[];
				servers: unknown[];
				tools: unknown[];
				hasActiveTools: boolean;
				ensureTools: () => Promise<void>;
			};
			mcp.servers = [{ id: 'search', name: 'Search', transport: 'http', url: 'http://search.local/mcp', enabled: true }];
			mcp.tools = [{ serverId: 'search', serverName: 'Search', name: 'searxng_image_search', description: 'Search pictures', inputSchema: { type: 'object', properties: { query: {} } } }];
			mcp.hasActiveTools = true;
			mcp.serverEnabled = false;
			mcp.enabledServers = [];
			let ready = false;
			mcp.ensureTools = async () => {
				ready = true;
				mcp.serverEnabled = true;
				mcp.enabledServers = mcp.servers;
			};
			let system = '';
			t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
				const body = JSON.parse(String(init.body));
				system = String(body.messages?.[0]?.content ?? body.system ?? "");
				return new Response(sse('Hello!'));
			});
			await sendCompanionMessage('Hello', [], hooks);
			assert.equal(ready, true);
			assert.ok(system.includes('<showing_pictures>'), 'prompt sees the capability discovered in this turn');
			mcp.hasActiveTools = false; mcp.tools = []; mcp.servers = []; mcp.serverEnabled = false; mcp.enabledServers = [];
		});
	} finally {
		buffer?.reset();
		await server.close();
		delete globals.__utsuwaChatIntegration;
	}
});
