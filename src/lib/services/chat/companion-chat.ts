import { profileSession, withProfileWrite } from '$lib/profiles/session';
// The one companion send/stream pipeline, shared by the main app and the
// desktop overlay. Both pages used to carry ~180 near-identical lines each,
// which had already drifted (the overlay forgot to filter empty messages). This
// centralizes prompt building, streaming (direct vs. server route), the
// post-turn processing, keepsakes, TTS, and the talking animation. Pages provide
// a small set of hooks to sync their own reactive state.
import { characterStore } from '$lib/stores/character.svelte';
import type { ThinkingPhase } from './chat-phase';
import { chatStore, type Message } from '$lib/stores/chat.svelte';
import { chatDraftStore } from '$lib/stores/chat-draft.svelte';
import { settingsStore } from '$lib/stores/settings.svelte';
import { modulesStore } from '$lib/stores/modules.svelte';
import { ttsStore } from '$lib/stores/tts.svelte';
import { personaStore } from '$lib/stores/persona.svelte';
import { wardrobeStore } from '$lib/stores/wardrobe.svelte';
import { vrmStore } from '$lib/stores/vrm.svelte';
import { animationLibraryStore } from '$lib/stores/animation-library.svelte';
import { toPromptActions } from '$lib/stores/animation-library-parser';
import { getTTSProvider } from '$lib/services/providers/registry';
import { buildTTSOptions } from '$lib/services/tts/tts-options';
import { cleanSpeechMarkers, stripThinkingBlocks } from '$lib/services/tts/chat-text';
import { completeJson, streamChat } from '$lib/services/llm/transport';
import { RETRY_DELAYS_MS } from '$lib/services/llm/retry';
import { missingLLMMessage, resolveActiveLLM, resolveVisionLLM, visionModelEnabled } from '$lib/services/llm/active-llm';

import { processCompanionTurn } from '$lib/services/chat/companion-turn';
import { parseResponse } from '$lib/ai/response-parser';
import { retrieveRelevantContext } from '$lib/engine/memory';
import { buildImageIntentSystemPrompt, buildSystemPrompt, buildMcpSecurityInstructions, truncateChatHistory, type PromptContext } from '$lib/ai/prompt-builder';
import { keepImage, type PreparedImage } from '$lib/services/storage/keepsakes';
import { extractReminderTags, tryExtractReminderFromUserMessage } from '$lib/utils/reminders';
import { imageSearchStore } from '$lib/stores/image-search.svelte';
import {
	closeImages,
	hasConfiguredImageSearchTool,
	imageFetchCapabilitySync,
	isShowImagesEnabled,
	reportImageIntentError,
	searchImages
} from '$lib/services/image-search';
import {
	chooseImageSearchTool,
	imageQueryFromMessage,
	isCloseImagesRequest,
	isDedicatedPictureTool,
	isExplicitImageRequest,
	isMoreImagesRequest,
	mentionsPictures,
	supportsImagePaging
} from '$lib/utils/image-search';
import { reminderStore } from '$lib/stores/reminders.svelte';
import { getWorkingMemory, ensureSession } from '$lib/engine/memory-session';
import { buildAdvancedParams, buildMessages, describeImagesRequest, type ChatLoopMessage } from '$lib/services/chat/turn-context';
import { TurnStream } from '$lib/services/chat/turn-stream';
import { pseudoCallFromTool } from '$lib/services/tts/speech-compiler';
import { buildSpeechTools, shouldUseSpeechTools } from '$lib/services/tts/tool-definitions';
import { env as publicEnv } from '$env/dynamic/public';
import { isMcpHardeningEnabled, parseToolNameList } from '$lib/services/mcp/protocol';
import { mcpStore } from '$lib/stores/mcp.svelte';
import { chatHintStore } from '$lib/stores/chat-hint.svelte';
import { callTool } from '$lib/services/mcp/capability';
import {
	MCP_MAX_ROUNDS,
	buildAssistantToolMessage,
	buildSendTools,
	buildToolResultMessages,
	capToolResult,
	collectToolResults,
	ensureToolPairs,
	findMcpTool,
	mcpCallsOnly,
	splitToolCalls,
	speechToolAck,
	stripFromStateFence,
	toOpenAiTool,
	type ToolResultEntry
} from '$lib/services/mcp/loop';
import type { McpCollectedToolCall, McpTool } from '$lib/types/mcp';
import type { TTSProvider } from '$lib/types';
import type { EventDefinition } from '$lib/types/events';

/** Why the open picture popup may show placeholders, for the prompt. */
function imagePreviewIssue(): 'ask' | 'missing' | undefined {
	try {
		const capability = imageFetchCapabilitySync();
		if (!capability.available || capability.blocked) return 'missing';
		return capability.asksFirst ? 'ask' : undefined;
	} catch {
		// Prompt building must never fail because of an optional hint.
		return undefined;
	}
}

/**
 * Page a "more" request should search. A tool without paging must not be asked
 * for page two: with pictures already on screen the core keeps them and shows
 * a notice, otherwise the subject is searched from page one.
 */
function wantMorePage(modelPage: number | undefined, sameQuery: boolean): number {
	const tool = chooseImageSearchTool(mcpStore.tools, mcpStore.imageSearchTool).tool;
	const canPage = !tool || supportsImagePaging(tool);
	const galleryOpen = imageSearchStore.isOpen && imageSearchStore.results.length > 0;
	if (!canPage && !galleryOpen) return 1;
	return modelPage ?? (imageSearchStore.isOpen && sameQuery ? imageSearchStore.currentPage + 1 : 1);
}

export interface CompanionChatHooks {
	/** Toggle the typing indicator. */
	setTyping: (typing: boolean) => void;
	/** The latest cleaned reply, for the speech bubble. */
	setLatestResponse: (response: string) => void;
	/** A visual-novel event the reply triggered. */
	setActiveEvent: (event: EventDefinition) => void;
	/** Blob-URL previews of images shown this turn (main app scrapbook). */
	onShownImages?: (shown: { id: string; url: string }[]) => void;
	/** The new memory the model recorded, if any. */
	onNewMemory?: (memory: string | undefined) => void;
	/** Runs just before streaming starts (e.g. the overlay collapses its chat). */
	beforeStream?: () => void;
	/** What she is doing right now (remembering, seeing, thinking). */
	setPhase?: (phase: ThinkingPhase) => void;
}

// The event text itself lives in the system prompt's <event> block.
const SYSTEM_EVENT_NUDGE =
	'System note: the <event> in your instructions just happened. React to it now. This is not a message from the user.';

async function buildCompanionPrompt(
	userMessage: string,
	hasImages: boolean,
	llmProvider: string,
	contextSize?: number,
	systemEvent?: string
): Promise<string> {
	const workingMemory = getWorkingMemory();
	const speechSettings = modulesStore.getModuleSettings('speech');
	// Speech switched off means no speak() instructions, whatever provider is picked
	const speechEnabled = modulesStore.getModuleState('speech')?.enabled === true;
	const context: PromptContext = {
		persona: personaStore.activeCard,
		state: characterStore.state,
		memories: await retrieveRelevantContext(userMessage, contextSize),
		userMessage,
		systemTime: new Date(),
		hasImages,
		showImagesEnabled: isShowImagesEnabled(),
		imageSearchAvailable: hasConfiguredImageSearchTool(),
		imageModalOpen: imageSearchStore.isVisible,
		imageModalQuery: imageSearchStore.isVisible ? imageSearchStore.currentQuery : undefined,
		imageModalPage: imageSearchStore.isVisible ? imageSearchStore.currentPage : undefined,
		imagePreviewIssue: imageSearchStore.isVisible ? imagePreviewIssue() : undefined,
		contextSize,
		pendingReminders: reminderStore.upcoming.map((r) => ({ triggerAt: r.triggerAt, content: r.content })),
		sessionStartedAt: workingMemory.sessionStartedAt,
		systemEvent,
		ttsProvider: speechEnabled ? speechSettings.activeProvider : undefined,
		ttsLanguage: speechSettings.activeLanguage || undefined,
		ttsAltLanguage: speechSettings.altLanguage || undefined,
		ttsAltEnabled: speechSettings.enableAltLanguage,
		// Same gate as the ttsTools injection in sendCompanionMessage: the
		// speech layer must mandate tool calls exactly when the tools are sent.
		ttsToolCalling: shouldUseSpeechTools(llmProvider, speechEnabled, speechSettings),
		avatarActions: toPromptActions(animationLibraryStore.enabledForLlm),
		wardrobe: systemEvent ? undefined : wardrobeStore.prompt
	};
	return buildSystemPrompt(context);
}

/**
 * Send a user message and run the full companion turn. Handles both transports
 * (direct provider call on desktop/local, server route on web/cloud), post-turn
 * state, keepsakes, TTS, and the talking animation. Errors surface via
 * chatStore.setError; the returned promise always resolves.
 */
export interface SendCompanionMessageOptions {
	/** When true, the message is delivered as a system event instead of a user turn. */
	systemEvent?: boolean;
	/** Give up when the model sends nothing for this long. */
	stallTimeoutMs?: number;
	/** Hard cap on the whole turn. */
	turnTimeoutMs?: number;
	/** Cap for the query-only picture recovery call. */
	imageRecoveryTimeoutMs?: number;
}

let activeTurn: AbortController | null = null;

/** Stop the reply in flight, if any. */
export function cancelActiveTurn() {
	activeTurn?.abort(new Error('Stopped'));
}

type ImageIntentRecovery =
	| { status: 'declined' }
	| { status: 'failed' }
	| {
			status: 'intent';
			imageSearch?: string;
			imagePage?: number;
			closeImages?: boolean;
	  };

/** Recovery must not keep the composer locked behind a hanging provider. */
const IMAGE_RECOVERY_TIMEOUT_MS = 8_000;

/**
 * Query-only recovery when native speech tools swallowed the state block.
 * It never asks for URLs and never runs a search tool. A valid answer without
 * picture fields is `declined`; only a failed call is `failed`, so the caller
 * never overrides the model's explicit "no".
 */
async function recoverImageIntent(
	content: string,
	llm: NonNullable<ReturnType<typeof resolveActiveLLM>>,
	signal: AbortSignal,
	currentQuery?: string,
	currentPage?: number,
	timeoutMs = IMAGE_RECOVERY_TIMEOUT_MS
): Promise<ImageIntentRecovery> {
	const controller = new AbortController();
	const timer = setTimeout(
		() => controller.abort(new Error('Image intent recovery timed out')),
		timeoutMs
	);
	const forwardAbort = () => controller.abort(signal.reason);
	if (signal.aborted) controller.abort(signal.reason);
	else signal.addEventListener('abort', forwardAbort, { once: true });
	try {
		const extracted = await completeJson({
			...llm,
			system: buildImageIntentSystemPrompt(),
			user: `User: ${content}
Currently open picture popup: ${currentQuery ?? 'none'} (page ${currentPage ?? 1}).`,
			maxTokens: 180,
			signal: controller.signal
		});
		if (!extracted) return { status: 'failed' };
		const parsed = parseResponse(extracted);
		if (!parsed.imageSearch && !parsed.closeImages) return { status: 'declined' };
		return {
			status: 'intent',
			imageSearch: parsed.imageSearch,
			imagePage: parsed.imagePage,
			closeImages: parsed.closeImages
		};
	} finally {
		clearTimeout(timer);
		signal.removeEventListener('abort', forwardAbort);
	}
}

export async function sendCompanionMessage(
	content: string,
	images: PreparedImage[],
	hooks: CompanionChatHooks,
	options: SendCompanionMessageOptions = {}
): Promise<void> {
	if (profileSession.paused) return;
	const {
		systemEvent = false,
		stallTimeoutMs = 90_000,
		turnTimeoutMs = 600_000,
		imageRecoveryTimeoutMs = IMAGE_RECOVERY_TIMEOUT_MS
	} = options;
	if (!content.trim() && images.length === 0) return;

	// A voice transcript can land while a reply (or a reminder turn) is still
	// running; keep it in the composer instead of dropping it.
	if (chatStore.isLoading) {
		if (!systemEvent) returnToComposer(content, images);
		return;
	}

	if (!modulesStore.isModuleEnabled('consciousness')) {
		if (!systemEvent) returnToComposer(content, images);
		chatStore.setError('Chat is disabled. Enable it in Settings > LLM Model.');
		return;
	}

	const shown = images.map((img) => ({ id: img.id, url: URL.createObjectURL(img.blob) }));

	let sent: Message | undefined;
	if (!systemEvent) {
		sent = chatStore.addMessage('user', content, shown.length ? shown : undefined);
		hooks.onShownImages?.(shown);
	}

	// Client fallback: if the user phrases a reminder naturally and the LLM
	// fails to emit a [reminder:...] tag, schedule it after the turn.
	const directReminder = systemEvent ? null : tryExtractReminderFromUserMessage(content);

	chatStore.setLoading(true);
	chatStore.setError(null);

	const guard = startTurnGuard(stallTimeoutMs, turnTimeoutMs);
	const { signal, untilAborted, bumpStall } = guard;
	hooks.setTyping(true);
	vrmStore.setThinking(true);
	hooks.setLatestResponse('');
	hooks.setPhase?.('remembering');
	hooks.beforeStream?.();

	// Tracks whether an OmniVoice streaming TTS session was started for this
	// turn. Declared here so the error path can cancel it.
	let streamingTTS = false;
	// The finished reply, so a Stop during post-processing can still tidy the bubble.
	let finishedReply: string | undefined;
	// The last "retrying" toast, cleared when the turn settles so it can't
	// linger next to the reply or the final error.
	let retryHint: string | null = null;

	// Only touch relationship-time state once the character has loaded, or an
	// early message would mutate the default state that load then discards.
	// System events (e.g. fired reminders) must not count as interaction.
	if (!systemEvent && characterStore.isReady) {
		characterStore.updateStreak();
		characterStore.updateDaysKnown();
	}

	try {
		const consciousnessSettings = modulesStore.getModuleSettings('consciousness');
		const llm = resolveActiveLLM();
		if (!llm) throw new Error(missingLLMMessage());
		const { provider } = llm;

		const contextSize = consciousnessSettings.contextSize || undefined;

		// Tool discovery must finish before the prompt is built: the image layer
		// and MCP security text depend on the actual capability/tool snapshot.
		const { mcpTools, mcpToolNames, confirmToolNames, security } = await untilAborted(
			prepareMcpTurn(provider, systemEvent ? '' : content)
		);

		let systemPrompt = await untilAborted(buildCompanionPrompt(
			content,
			images.length > 0,
			provider,
			contextSize,
			systemEvent ? content : undefined
		));

		// Prompt building (memory retrieval) is done; the model call starts now
		hooks.setPhase?.(images.length > 0 ? 'seeing' : 'thinking');

		// A separate vision model looks first, and the chat model gets its
		// description instead of the image bytes.
		let imageDescription: string | undefined;
		if (images.length > 0 && visionModelEnabled()) {
			const vision = resolveVisionLLM();
			if (!vision) {
				throw new Error('Pick a vision model in Settings > LLM Model, or turn off the separate vision model.');
			}
			const request = describeImagesRequest(content, images);
			bumpStall();
			try {
				imageDescription = await untilAborted(streamChat(
					{
						...vision,
						messages: [{ role: 'user', content: request.content }],
						systemPrompt: request.system,
						// Small local vision models (moondream, llava) drift into gibberish
						// at their default temperature. Cloud reasoning models reject
						// anything but the default, so only local ones get pinned.
						...(vision.isLocal && { temperature: 0 }),
						signal
					},
					() => bumpStall()
				));
			} catch (err) {
				if (signal.aborted) throw err;
				throw new Error(`Vision model: ${err instanceof Error ? err.message : 'request failed'}`);
			}
			guard.pauseStall();
			if (!stripThinkingBlocks(imageDescription).trim()) throw new Error('Vision model: the reply was empty');
		}

		chatStore.addMessage('assistant', '');
		let messages: ChatLoopMessage[] = buildMessages(chatStore.messages.slice(0, -1), images, imageDescription);
		// A system event adds no chat bubble, so the history would end on her last
		// reply. DeepSeek thinking mode rejects that (#288) and other providers
		// read it as a reply to continue, so the request always ends on a user turn.
		if (systemEvent) messages.push({ role: 'user', content: SYSTEM_EVENT_NUDGE });
		const currentQuestion = [...messages].reverse().find((message) => message.role === 'user');

		// Snapshot speech settings at turn start so mid-stream changes cannot
		// corrupt an ongoing TTS session, then start OmniVoice streaming before
		// the LLM call so the first sentence can be synthesised while the model
		// is still generating the rest of the reply.
		const displaySpeechSettings = modulesStore.getModuleSettings('speech');
		const displayTtsProvider = displaySpeechSettings.activeProvider as TTSProvider;
		const speechState = modulesStore.getModuleState('speech');

		const ttsConfig = settingsStore.getProviderConfig(displayTtsProvider);
		const ttsMeta = getTTSProvider(displayTtsProvider);
		const ttsOptions = buildTTSOptions(displaySpeechSettings, displayTtsProvider, ttsConfig, ttsMeta);

		streamingTTS =
			speechState?.enabled && displayTtsProvider === 'omnivoice'
				? await ttsStore.beginStreaming(ttsOptions)
				: false;
		const stream = new TurnStream(displayTtsProvider === 'omnivoice', {
			show: (text) => chatStore.updateLastMessage(text),
			speak: streamingTTS ? (chunk) => ttsStore.feedStreaming(chunk) : undefined
		});

		const onRetry = (attempt: number, delayMs: number) => {
			bumpStall();
			const wait = delayMs >= 1000 ? ` in ${Math.round(delayMs / 1000)}s` : '';
			retryHint = `The model is busy, retrying${wait} (${attempt}/${RETRY_DELAYS_MS.length})`;
			chatHintStore.showHint(retryHint);
		};

		const onDelta = (roundFull: string) => {
			if (signal.aborted) return;
			bumpStall();
			if (roundFull) vrmStore.setThinking(false);
			stream.delta(roundFull);
		};

		const useMcpLoop = mcpTools.length > 0;
		// Added before truncation so the layer counts against the context budget.
		if (security) systemPrompt += '\n\n' + security;

		// Tool schemas are sent with every round; count them against the context
		// budget so large MCP schemas cannot silently overflow the window.
		const toolSchemaContext =
			mcpTools.length > 0 ? JSON.stringify(mcpTools.map(toOpenAiTool)) : undefined;

		const advancedParams = buildAdvancedParams(llm.custom, consciousnessSettings);

		const sendTools = buildSendTools(
			buildSpeechTools(provider, speechState?.enabled === true, displaySpeechSettings),
			mcpTools
		);

		const maxRounds = useMcpLoop ? MCP_MAX_ROUNDS : 1;
		let sawToolCall = false;

		for (let round = 0; round < maxRounds; round++) {
			stream.startRound();
			const roundCalls: McpCollectedToolCall[] = [];
			let roundReasoning: string | undefined;
			const onReasoning = (reasoning: string) => {
				if (signal.aborted) return;
				bumpStall();
				roundReasoning = reasoning;
			};

			// Re-budget before every round: tool results from earlier rounds grow
			// the history. Truncation runs per round (not once before the loop)
			// and repairs assistant/tool pairs the cut may have separated.
			if (contextSize && contextSize > 0 && messages.length > 0) {
				messages = ensureToolPairs(
					messages,
					truncateChatHistory(messages, systemPrompt, contextSize, toolSchemaContext, currentQuestion)
				);
			}

			const onToolCall = (name: string, args: Record<string, unknown>, id?: string) => {
				if (signal.aborted) return;
				bumpStall();
				sawToolCall = true;
				roundCalls.push({ id: id ?? `call_${round}_${roundCalls.length}`, name, args });
				// An MCP tool that happens to be named like a speech tool must not
				// be treated as one.
				const pseudo = mcpToolNames.has(name) ? null : pseudoCallFromTool(name, args);
				if (pseudo) stream.toolCall(pseudo);
			};

			const isFinalRound = round === maxRounds - 1;
			// The budget is spent: tell the model to answer with what it has.
			// The tools stay defined — providers reject calls for tools that are
			// not offered, so stripping them would turn a stray call into an error.
			if (isFinalRound && useMcpLoop) {
				messages.push({
					role: 'user',
					content:
						'System note: tool budget reached — answer now with the information you already have, without further tool calls.'
				});
			}

			bumpStall();
			const roundText = await untilAborted(
				streamChat(
					{ ...llm, messages, systemPrompt, tools: sendTools, signal, onRetry, onReasoning, ...advancedParams },
					onDelta,
					onToolCall
				)
			);
			guard.pauseStall();

			// Final round: no MCP calls left, or the round budget is spent.
			const final = mcpCallsOnly(roundCalls, mcpTools).length === 0 || round === maxRounds - 1;
			stream.endRound(roundText, final);
			if (final) break;

			// Feed the results back and let the model continue. Every call gets
			// a result — the OpenAI protocol requires it — including speech
			// tools, which get a small ack instead of an execution.
			messages.push(buildAssistantToolMessage(stripFromStateFence(roundText), roundCalls, roundReasoning));
			// Bound the work one round may trigger: excess calls are answered
			// with an error instead of spawning dozens of processes/requests.
			const { run, skipped } = splitToolCalls(roundCalls);
			// allSettled: one unexpected failure must not abort the whole turn —
			// the model gets an error result and can still answer.
			// Stop can release the chat UI before the remote tool has answered.
			// Keep switching blocked until its outcome is known.
			const settled = await untilAborted(withProfileWrite(() => Promise.allSettled(
				run.map((call) => runToolCall(call, mcpTools, mcpToolNames, confirmToolNames, signal))
			)));
			const toolEntries = collectToolResults(settled, run, skipped);
			messages.push(...buildToolResultMessages(toolEntries));
		}

		// Native dialogue is kept in the saved response here, not replayed
		// through onDelta, which would synthesize the native calls a second time.
		const fullContent = stream.content;
		// Nothing came back (or only thinking): an in-stream failure some provider
		// didn't label. Don't save or speak a stand-in reply.
		if (!sawToolCall && !stripThinkingBlocks(fullContent).trim()) {
			throw new Error('The model sent an empty reply. Try again.');
		}

		hooks.setTyping(false);
		vrmStore.setThinking(false);

		if (streamingTTS) {
			// Intentionally fire-and-forget: endStreaming flushes the buffer and
			// waits for the orchestrator to finish, but memory/event/image
			// processing (processCompanionTurn) must not be blocked.
			void ttsStore.endStreaming();
		}

		// For OmniVoice the raw response contains speak({...}) / gesture({...})
		// pseudo-tool-calls. Strip them and non-verbal markers before
		// memory/fact extraction, but keep the ```json state fence: parseResponse() extracts the state updates from
		// it and cuts the dialogue there — models sometimes repeat their
		// whole reply after the block, and without the fence that repeat
		// would survive in the dialogue and duplicate the chat message.
		const cleanedCompanionResponse =
			displayTtsProvider === 'omnivoice'
				? cleanSpeechMarkers(fullContent, { keepStateFences: true })
				: fullContent;
		finishedReply = cleanedCompanionResponse;

		const turn = await untilAborted(withProfileWrite(() => processCompanionTurn({
			userMessage: content,
			companionResponse: cleanedCompanionResponse,
			llm: { ...llm, hasImages: images.length > 0 },
			systemEvent,
			showImagesEnabled: isShowImagesEnabled(),
		})));

		if (directReminder) await scheduleReminderFallback(directReminder, fullContent);

		hooks.onNewMemory?.(turn.newMemory);
		if (turn.triggeredEvent) hooks.setActiveEvent(turn.triggeredEvent);

		const displayDialogue = turn.dialogue;

		// The model hands image intent over as a query in the state JSON. The app
		// runs the configured MCP search tool and publishes structured results.
		// A clear close request is honored even when the model forgets the field.
		let imageSearch = turn.imageSearch;
		let imagePage = turn.imagePage;
		let closeRequested = turn.closeImages || isCloseImagesRequest(content);
		let recovery: ImageIntentRecovery | null = null;
		const canRecover =
			!systemEvent &&
			!imageSearch &&
			!closeRequested &&
			isShowImagesEnabled() &&
			hasConfiguredImageSearchTool() &&
			// Only an explicit picture request (or a model reply that talks
			// about pictures it forgot to set) is worth the extra provider call.
			// A bare "show me ..." would run the recovery on every such turn and
			// delay the reply by up to the recovery timeout.
			(isExplicitImageRequest(content) ||
				isMoreImagesRequest(content) ||
				mentionsPictures(displayDialogue));
		if (canRecover) {
			try {
				recovery = await untilAborted(
					recoverImageIntent(
						content,
						llm,
						signal,
						imageSearchStore.isOpen ? imageSearchStore.currentQuery : undefined,
						imageSearchStore.isOpen ? imageSearchStore.currentPage : undefined,
						imageRecoveryTimeoutMs
					)
				);
				if (recovery.status === 'intent') {
					if (recovery.closeImages) closeRequested = true;
					if (recovery.imageSearch) {
						imageSearch = recovery.imageSearch;
						imagePage = recovery.imagePage;
					}
				}
			} catch (err) {
				if (signal.aborted) throw err;
				recovery = { status: 'failed' };
			}
		}
		if (!closeRequested && !imageSearch && isMoreImagesRequest(content) && imageSearchStore.isOpen && imageSearchStore.currentQuery) {
			imageSearch = imageSearchStore.currentQuery;
			imagePage = imageSearchStore.currentPage + 1;
		}
		if (
			!closeRequested &&
			!imageSearch &&
			!systemEvent &&
			recovery?.status === 'failed' &&
			// Only an explicit picture request may fall back to the user's own
			// wording. "Show me the code" is not a picture wish; a failed
			// recovery must not start a search for it.
			isExplicitImageRequest(content) &&
			!isMoreImagesRequest(content)
		) {
			// The recovery call failed and the model named no subject. Only then
			// may the user's own wording stand in; a successful recovery that
			// declined picture intent is never overridden.
			const fallback = imageQueryFromMessage(content);
			if (fallback) {
				imageSearch = fallback;
				imagePage = undefined;
			}
		}
		if (closeRequested) closeImages();
		else if (
			!imageSearch &&
			!systemEvent &&
			isShowImagesEnabled() &&
			!hasConfiguredImageSearchTool() &&
			isExplicitImageRequest(content)
		) {
			const choice = chooseImageSearchTool(mcpStore.tools, mcpStore.imageSearchTool);
			reportImageIntentError('', choice.error ?? 'no_tool');
		} else if (
			!imageSearch &&
			!systemEvent &&
			isShowImagesEnabled() &&
			canRecover &&
			(recovery?.status !== 'declined' || isMoreImagesRequest(content)) &&
			isExplicitImageRequest(content)
		) {
			// The model asked for pictures or a page but supplied no subject. Show
			// the error instead of silently doing nothing. A recovery answer that
			// explicitly declined picture intent stays silent.
			reportImageIntentError('', 'empty_query');
		} else if (imageSearch && isShowImagesEnabled()) {
			const sameQuery =
				imageSearchStore.currentQuery.trim().toLowerCase() === imageSearch.trim().toLowerCase();
			const wantsMore = isMoreImagesRequest(content);
			// Only an explicit "more" may advance the page. Models sometimes set
			// image_page for "show me those again", which would make a non-paging
			// tool fail with no_paging instead of showing the pictures again.
			const nextPage = wantsMore ? wantMorePage(imagePage, sameQuery) : 1;
			void searchImages(imageSearch, nextPage);
		}

		chatStore.updateLastMessage(displayDialogue);
		hooks.setLatestResponse(displayDialogue);

		if (displayDialogue) {
			// During OmniVoice streaming the avatar is driven by ttsStore.isSpeaking
			// and the real audio analyser, so a text-length estimate would desync.
			// Only fall back to the estimated talking timer for non-streaming paths.
			if (!streamingTTS) {
				vrmStore.startTalking(displayDialogue);
			}

			if (speechState?.enabled && !streamingTTS) {
				ttsStore.speak(displayDialogue, ttsOptions);
			}
		}

		await keepShownImages(images, turn.newMemory);
	} catch (err) {
		if (streamingTTS) ttsStore.cancelStreaming();
		if (signal.aborted) {
			if (finishedReply !== undefined) {
				const { cleanedText } = extractReminderTags(finishedReply);
				chatStore.updateLastMessage(parseResponse(cleanedText, characterStore.state.name).dialogue);
			}
			chatHintStore.showHint(signal.reason instanceof Error ? signal.reason.message : 'Stopped');
		} else {
			chatStore.setError(err instanceof Error ? err.message : 'Unknown error');
			if (sent) bounceBack(sent, images);
		}
		hooks.setTyping(false);
		vrmStore.setThinking(false);
	} finally {
		if (retryHint && chatHintStore.hint === retryHint) chatHintStore.clearHint();
		guard.dispose();
		chatStore.setLoading(false);
	}
}

// Stop, stall and the hard cap all abort the same controller. Awaits that
// may hang are raced against it, so the turn always settles promptly.
function startTurnGuard(stallTimeoutMs: number, turnTimeoutMs: number) {
	const controller = new AbortController();
	activeTurn = controller;
	const { signal } = controller;
	const timeOut = () => controller.abort(new Error('Reply timed out'));
	const aborted = new Promise<never>((_, reject) =>
		signal.addEventListener('abort', () => reject(signal.reason), { once: true })
	);
	aborted.catch(() => {});
	const turnTimer = setTimeout(timeOut, turnTimeoutMs);
	let stallTimer: ReturnType<typeof setTimeout> | undefined;
	return {
		signal,
		untilAborted: <T>(work: Promise<T>) => Promise.race([work, aborted]),
		// Text, tool calls and streamed reasoning count as progress. A model that
		// thinks without streaming its reasoning can still hit the stall limit.
		bumpStall: () => {
			clearTimeout(stallTimer);
			stallTimer = setTimeout(timeOut, stallTimeoutMs);
		},
		pauseStall: () => clearTimeout(stallTimer),
		dispose: () => {
			clearTimeout(turnTimer);
			clearTimeout(stallTimer);
			if (activeTurn === controller) activeTurn = null;
		}
	};
}

// MCP tools for this turn (client-side loop). Without configured servers
// the whole path is skipped: no probe, no request fields, so users who
// never touch MCP see the exact same chat behavior as before.
// Anthropic requests carry no tool definitions at all, so MCP stays out
// of that path.
async function prepareMcpTurn(provider: string, content: string) {
	const mcpConfigured = mcpStore.servers.some((s) => s.enabled);
	if (mcpConfigured) {
		try {
			await mcpStore.ensureTools();
		} catch {
			// Tool discovery must never break the chat turn; MCP stays off.
		}
	}
	// Snapshot only tools whose server is still enabled: a server disabled
	// while tools were cached must not stay callable in this turn.
	const enabledServerIds = new Set(
		mcpStore.servers.filter((s) => s.enabled).map((s) => s.id)
	);
	// Picture search is app-driven: the model only sets a query in its state
	// JSON. Dedicated picture tools stay hidden so models do not call them
	// themselves and narrate the call twice. General web search stays
	// available, except on a picture turn where the app already searches.
	// Narrow on purpose: "find me a hotel" is a web-search turn, not a picture
	// turn, and keeping its search tool matters.
	const imageTurn = isExplicitImageRequest(content) || isMoreImagesRequest(content);
	const selectedImageTool = chooseImageSearchTool(
		mcpStore.tools,
		mcpStore.imageSearchTool
	).tool;
	const mcpTools =
		mcpConfigured && provider !== 'anthropic' && mcpStore.hasActiveTools
			? mcpStore.tools.filter(
					(tool) =>
						enabledServerIds.has(tool.serverId) &&
						!isDedicatedPictureTool(tool) &&
						!(
							imageTurn &&
							selectedImageTool?.serverId === tool.serverId &&
							selectedImageTool.name === tool.name
						)
				)
			: [];
	// Hardening is on unless opted out: tool results are untrusted data and
	// state-changing actions need an explicit user request.
	const confirmToolNames = new Set(parseToolNameList(publicEnv.PUBLIC_MCP_CONFIRM_TOOLS));
	const security =
		mcpTools.length > 0
			? buildMcpSecurityInstructions({
					mcpActive: true,
					hardeningEnabled: isMcpHardeningEnabled(publicEnv.PUBLIC_MCP_PROMPT_HARDENING),
					confirmTools: [...confirmToolNames]
				})
			: '';
	return { mcpTools, mcpToolNames: new Set(mcpTools.map((tool) => tool.name)), confirmToolNames, security };
}

async function runToolCall(
	call: McpCollectedToolCall,
	mcpTools: McpTool[],
	mcpToolNames: Set<string>,
	confirmToolNames: Set<string>,
	signal: AbortSignal
): Promise<ToolResultEntry> {
	if (!mcpToolNames.has(call.name)) {
		// Speech tools (speak/pause/gesture) are acknowledged; a
		// name that is neither speech nor MCP is hallucinated.
		return pseudoCallFromTool(call.name, call.args) !== null
			? { call, content: speechToolAck(call.args) }
			: { call, content: `Error: unknown tool "${call.name}"` };
	}
	if (confirmToolNames.has(call.name)) {
		return {
			call,
			content: `Tool "${call.name}" requires manual user confirmation and was NOT executed. Ask the user how to proceed.`
		};
	}
	const tool = findMcpTool(mcpTools, call.name);
	const server = tool
		? mcpStore.servers.find((s) => s.id === tool.serverId && s.enabled)
		: undefined;
	if (!server) {
		return {
			call,
			content: `Error: no enabled MCP server configured for tool "${call.name}"`
		};
	}
	if (
		server.askBeforeRun !== false &&
		!(await mcpStore.confirmToolCall({ serverName: server.name, toolName: call.name, args: call.args }, signal))
	) {
		return {
			call,
			content: `The user declined to run tool "${call.name}"; it was NOT executed. Do not retry it unless the user asks.`
		};
	}
	if (signal.aborted) throw signal.reason;
	const result = await callTool(server, call.name, call.args);
	const content = result.isError ? `Error: ${result.content}` : result.content;
	return { call, content: capToolResult(content), injectAsUser: server.injectResultsAsUser };
}

// Schedule the direct fallback only when the LLM did not emit any reminder
// tag itself. This prevents duplicate reminders when the model correctly
// schedules one via [reminder:...].
async function scheduleReminderFallback(
	directReminder: NonNullable<ReturnType<typeof tryExtractReminderFromUserMessage>>,
	fullContent: string
) {
	const { reminders: llmReminders } = extractReminderTags(fullContent);
	if (llmReminders.length === 0) {
		// ensureSession creates a session on demand, so a reminder phrased right
		// after a reload still gets scheduled without resuming stale sessions.
		const sessionId = await ensureSession();
		if (sessionId) {
			try {
				await reminderStore.addReminder(
					directReminder.content,
					directReminder.triggerAt,
					sessionId
				);
			} catch (e) {
				console.error('[Reminder] Direct scheduling failed:', e);
			}
		}
	}
}

// A turn that failed before she said anything goes back into the composer, so
// the user can just resend and the history doesn't end up with the question twice.
function bounceBack(sent: Message, images: PreparedImage[]) {
	// at() rather than slice(-2) destructuring: with one message, the pair
	// shifts and the sent message lands in `before`.
	const last = chatStore.messages.at(-1);
	const before = chatStore.messages.at(-2);
	const unanswered =
		last?.id === sent.id || (before?.id === sent.id && last?.role === 'assistant' && !last.content);
	if (!unanswered || chatDraftStore.draft.trim() || chatDraftStore.pending.length) return;
	chatStore.removeMessage(sent.id);
	chatDraftStore.draft = sent.content;
	for (const image of images) chatDraftStore.addPending(image, URL.createObjectURL(image.blob));
}

function returnToComposer(content: string, images: PreparedImage[]) {
	chatDraftStore.draft = [chatDraftStore.draft.trim(), content.trim()].filter(Boolean).join(' ');
	for (const image of images) chatDraftStore.addPending(image, URL.createObjectURL(image.blob));
}

// She's seen the images and responded; keep them as local keepsakes.
// A failed save (quota, decode) must not fail a turn that already landed.
async function keepShownImages(images: PreparedImage[], note: string | undefined) {
	if (images.length === 0) return;
	try {
		await Promise.all(
			images.map((img) => keepImage(img.id, img.blob, { mimeType: img.mimeType, note }))
		);
	} catch (e) {
		console.debug('[Keepsake] save failed:', e);
		chatHintStore.showHint("Couldn't save that photo to the board.");
	}
}
