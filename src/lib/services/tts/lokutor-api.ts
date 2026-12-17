import { LOKUTOR_BASE_URL } from '../providers/provider-defaults.ts';

export const LOKUTOR_MODEL = 'versa-2.0';
export const LOKUTOR_VOICES = [
	{ id: 'F1', name: 'Claire' },
	{ id: 'F2', name: 'Sophie' },
	{ id: 'F3', name: 'Emma' },
	{ id: 'F4', name: 'Maria' },
	{ id: 'F5', name: 'Isabella' },
	{ id: 'M1', name: 'James' },
	{ id: 'M2', name: 'Oliver' },
	{ id: 'M3', name: 'Lucas' },
	{ id: 'M4', name: 'Ethan' },
	{ id: 'M5', name: 'Noah' }
];

export const LOKUTOR_DEFAULTS = {
	defaultBaseUrl: LOKUTOR_BASE_URL,
	models: [{ id: LOKUTOR_MODEL, name: 'Versa 2.0' }],
	voices: LOKUTOR_VOICES
};

function validVoice(id: unknown): id is string {
	return typeof id === 'string' && /^[FM][1-5]$/.test(id);
}

// The public endpoint returns both a short list and full language metadata.
// Keep only the id and display name, with a bundled list for offline setup.
export function parseLokutorVoices(data: unknown) {
	const voices = new Map<string, string>();
	if (Array.isArray(data)) {
		for (const item of data) {
			if (!validVoice(item?.id) || typeof item.name !== 'string') continue;
			const name = item.name.trim();
			if (name && name.length <= 64) voices.set(item.id, name);
		}
	}
	return Array.from(voices, ([id, name]) => ({ id, name }));
}

// Both the desktop client and web proxy construct the wire body here. A
// saved model, speed or custom base URL from another service cannot leak in.
export function lokutorBody(input: unknown, voice: unknown) {
	if (typeof input !== 'string' || !input.trim()) throw new Error('Lokutor needs text to read.');
	if (input.length > 10_000 || Array.from(input).length > 5000) {
		throw new Error('Lokutor accepts up to 5,000 characters per request.');
	}
	if (!validVoice(voice)) throw new Error('Pick a Lokutor voice in Settings > TTS.');
	return { model: LOKUTOR_MODEL, input, voice, response_format: 'mp3' };
}

export function lokutorSpeechRequest(
	body: ReturnType<typeof lokutorBody>,
	authorization: string,
	signal?: AbortSignal
): RequestInit {
	return {
		method: 'POST',
		headers: { Authorization: authorization, 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
		redirect: 'error',
		signal
	};
}

export async function loadLokutorVoices(send: typeof fetch, signal: AbortSignal, direct: boolean) {
	const url = direct ? LOKUTOR_BASE_URL + '/audio/voices' : '/api/tts/lokutor';
	const response = await send(url, { signal, redirect: 'error' });
	if (!response.ok) throw new Error('Lokutor voice list unavailable.');
	const result = await response.json();
	const voices = parseLokutorVoices(result?.data);
	if (!voices.length) throw new Error('Lokutor returned no voices.');
	return voices;
}
