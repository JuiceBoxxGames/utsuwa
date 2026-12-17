import { OPENAI_SPEECH_BASE } from '../providers/provider-defaults.ts';
import { REALTIME_SPEECH_MODEL, supportsOpenAIVoice } from './openai-speech.ts';

export const PCM_RATE = 24_000;

export function requestOpenAISession(send: typeof fetch, authorization: string, voice: string, signal: AbortSignal) {
	return send(OPENAI_SPEECH_BASE + '/realtime/client_secrets', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Authorization: authorization },
		redirect: 'error',
		signal,
		body: JSON.stringify({
			expires_after: { anchor: 'created_at', seconds: 60 },
			session: {
				type: 'realtime',
				model: REALTIME_SPEECH_MODEL,
				audio: { output: { voice, format: { type: 'audio/pcm', rate: PCM_RATE } } }
			}
		})
	});
}

// The web route takes only a voice and the user's own key. Never forward a
// client-supplied session, script, URL or tools to the credential endpoint.
export async function proxyOpenAISession(request: Request): Promise<Response> {
	const authorization = request.headers.get('authorization');
	if (!authorization || !/^Bearer \S+$/i.test(authorization)) return new Response(null, { status: 401 });
	const body = await request.json().catch(() => null);
	if (typeof body?.voice !== 'string' || !supportsOpenAIVoice(REALTIME_SPEECH_MODEL, body.voice)) {
		return new Response(null, { status: 400 });
	}
	try {
		const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
		const result = await requestOpenAISession(fetch, authorization, body.voice, signal);
		if (!result.ok) return new Response(null, { status: result.status });
		const { value } = await result.json();
		if (typeof value !== 'string' || !value.startsWith('ek_')) return new Response(null, { status: 502 });
		return Response.json({ value }, { headers: { 'Cache-Control': 'no-store' } });
	} catch {
		return new Response(null, { status: 502 });
	}
}
