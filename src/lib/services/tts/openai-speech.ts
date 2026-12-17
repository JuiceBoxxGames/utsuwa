// https://developers.openai.com/api/docs/deprecations
export const REALTIME_SPEECH_MODEL = 'gpt-realtime-2.1-mini';
const SHUTDOWN = Date.UTC(2027, 0, 6);
const LEGACY_MODELS = [
	{ id: 'tts-1', name: 'TTS-1 (Standard)' },
	{ id: 'tts-1-hd', name: 'TTS-1 HD (High Fidelity)' },
	{ id: 'gpt-4o-mini-tts', name: 'GPT-4o Mini TTS' }
];
const REALTIME_VOICES = [
	'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar'
];

const TTS_1_VOICES = ['alloy', 'ash', 'coral', 'echo', 'fable', 'onyx', 'nova', 'sage', 'shimmer'];

export function supportsOpenAIVoice(model: string | undefined, voice: string): boolean {
	if (model === REALTIME_SPEECH_MODEL) return REALTIME_VOICES.includes(voice);
	return model?.startsWith('gpt-4o-mini-tts') || TTS_1_VOICES.includes(voice);
}

// Use one list for the registry and for both /models clients. Other Realtime
// models and chat models must never be sent to /audio/speech.
export function openAISpeechModels(available?: { id: string }[], now = Date.now()) {
	const models = [{ id: REALTIME_SPEECH_MODEL, name: 'GPT Realtime 2.1 Mini' }];
	if (now < SHUTDOWN) {
		models.push(...LEGACY_MODELS);
		for (const { id } of available ?? []) {
			if (/^(?:gpt-4o-mini-tts-\d{4}-\d\d-\d\d|tts-1(?:-hd)?-\d{4})$/.test(id)) {
				models.push({ id, name: id });
			}
		}
	}
	return available ? models.filter((model) => available.some(({ id }) => model.id === id)) : models;
}

// An empty model in an existing profile used tts-1. Only a deliberate choice
// of Realtime should change how that profile sends speech.
export function openAISpeechNotice(model?: string, voice?: string, now = Date.now()) {
	if (model !== REALTIME_SPEECH_MODEL && now >= SHUTDOWN) return 'retired';
	if (voice && !supportsOpenAIVoice(model, voice)) return 'voice';
	return model === REALTIME_SPEECH_MODEL ? null : 'legacy';
}
