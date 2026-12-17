import { LOKUTOR_BASE_URL } from '../providers/provider-defaults.ts';
import { loadLokutorVoices, lokutorBody, lokutorSpeechRequest } from './lokutor-api.ts';

const noStore = { 'Cache-Control': 'no-store' };

export async function lokutorProxy(request: Request): Promise<Response> {
	const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]);
	if (request.method === 'GET') {
		try {
			const data = await loadLokutorVoices(fetch, signal, true);
			return Response.json({ data }, { headers: noStore });
		} catch {
			return new Response(null, { status: 502 });
		}
	}

	const authorization = request.headers.get('authorization');
	if (!authorization || !/^Bearer \S+$/i.test(authorization)) return new Response(null, { status: 401 });
	let body;
	try {
		const data = await request.json();
		body = lokutorBody(data?.input, data?.voice);
	} catch {
		return new Response(null, { status: 400 });
	}

	try {
		const upstream = await fetch(
			LOKUTOR_BASE_URL + '/audio/speech',
			lokutorSpeechRequest(body, authorization, signal)
		);
		// Do not relay error details, cookies, or redirects to the browser.
		if (!upstream.ok) return new Response(null, { status: upstream.status, headers: noStore });
		return new Response(upstream.body, {
			headers: { ...noStore, 'Content-Type': 'audio/mpeg' }
		});
	} catch {
		return new Response(null, { status: 502 });
	}
}
