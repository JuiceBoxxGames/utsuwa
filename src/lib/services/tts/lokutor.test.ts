import assert from 'node:assert/strict';
import test from 'node:test';
import { getTTSProvider as metadata } from '../providers/registry.ts';
import { getTTSProvider } from './index.ts';
import { LokutorTTS } from './lokutor.ts';
import { loadLokutorVoices, lokutorBody, LOKUTOR_VOICES, parseLokutorVoices } from './lokutor-api.ts';
import { lokutorProxy } from './lokutor-proxy.ts';
import { buildTTSOptions } from './tts-options.ts';
import { DEFAULT_SPEECH_SETTINGS } from '../modules/settings.ts';

const endpoint = 'https://example.com/api/tts/lokutor';
const auth = { Authorization: 'Bearer own-key' };
const script = { model: 'versa-2.0', input: 'Hi there.', voice: 'M3', response_format: 'mp3' };
const audio = new Uint8Array([1, 2, 3]);

test('the Lokutor provider is a separate cloud service with a named voice catalog', () => {
	const provider = metadata('lokutor');
	assert.equal(provider?.requiresApiKey, true);
	assert.equal(provider?.defaultBaseUrl, 'https://api.lokutor.com/v1');
	assert.equal(provider?.models?.[0].id, script.model);
	assert.equal(provider?.voices?.[0].id, 'F1');
	assert.equal(provider?.voices?.length, 10);
	assert.ok(getTTSProvider({ provider: 'lokutor' }) instanceof LokutorTTS);
	const options = buildTTSOptions(
		{ ...DEFAULT_SPEECH_SETTINGS, activeVoiceId: 'M3', speed: 1.9, enableAltLanguage: true, altVoiceId: 'clone:local' },
		'lokutor', { apiKey: 'own-key', baseUrl: 'https://wrong.example' }, provider
	);
	assert.deepEqual(options, { provider: 'lokutor', apiKey: 'own-key', voiceId: 'M3' });
});

test('voice lookup never needs a key, and only names and valid IDs reach the client', async (t) => {
	const data = [{ id: 'F1', name: ' Claire ', secret: 'private' }, { id: 'M2', name: 'Oliver' }];
	const expected = [{ id: 'F1', name: 'Claire' }, { id: 'M2', name: 'Oliver' }];
	assert.deepEqual(parseLokutorVoices([null, {}, { id: 'M6', name: 'Bad' }, ...data, data[0]]), expected);
	assert.deepEqual(parseLokutorVoices(LOKUTOR_VOICES), LOKUTOR_VOICES);
	t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
		assert.equal(url, 'https://api.lokutor.com/v1/audio/voices');
		assert.equal(new Headers(init.headers).has('authorization'), false);
		assert.equal(init.redirect, 'error');
		return Response.json({ data });
	});
	const reply = await lokutorProxy(new Request(endpoint, { headers: auth }));
	assert.deepEqual(await reply.json(), { data: expected });
	const load: typeof fetch = async (url, init) => {
		assert.equal(url, '/api/tts/lokutor');
		assert.equal(new Headers(init?.headers).has('authorization'), false);
		return Response.json({ data });
	};
	assert.deepEqual(await loadLokutorVoices(load, new AbortController().signal, false), expected);
});

test('provider and proxy share the same input limits, including Unicode code points', () => {
	assert.equal(lokutorBody('𠮷'.repeat(5000), 'F1').input.length, 10_000);
	assert.throws(() => lokutorBody('x'.repeat(5001), 'F1'), /5,000/);
	assert.throws(() => lokutorBody(' ', 'F1'), /text/);
	assert.throws(() => lokutorBody('Test', 'clone:one'), /voice/);
});

test('the hosted proxy rebuilds the body and strips arbitrary headers, cookies and error text', async (t) => {
	let sent = 0;
	t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
		assert.equal(url, 'https://api.lokutor.com/v1/audio/speech');
		assert.equal(init.method, 'POST');
		assert.deepEqual(init.headers, { ...auth, 'Content-Type': 'application/json' });
		assert.deepEqual(JSON.parse(String(init.body)), script);
		assert.equal(init.redirect, 'error');
		sent++;
		if (sent === 2) return new Response('private detail', { status: 403 });
		return new Response(audio, { headers: { 'Set-Cookie': 'secret' } });
	});
	const send = () => lokutorProxy(new Request(endpoint + '?url=https://wrong.example', {
		method: 'POST',
		headers: { ...auth, Cookie: 'private', 'X-Unrelated': 'no' },
		body: JSON.stringify({
			...script, model: 'other', speed: 2, response_format: 'wav', baseUrl: 'https://wrong.example'
		})
	}));
	const result = await send();
	assert.deepEqual(new Uint8Array(await result.arrayBuffer()), audio);
	assert.equal(result.headers.get('content-type'), 'audio/mpeg');
	assert.equal(result.headers.get('cache-control'), 'no-store');
	assert.equal(result.headers.get('set-cookie'), null);
	const denied = await send();
	assert.equal(denied.status, 403);
	assert.equal(await denied.text(), '');
	assert.equal(sent, 2);
});

test('missing credentials, invalid voices and oversized scripts never leave the proxy', async (t) => {
	const outbound = t.mock.method(globalThis, 'fetch', async () => new Response(null));
	const send = (headers: Record<string, string>, body: string) =>
		lokutorProxy(new Request(endpoint, { method: 'POST', headers, body }));
	assert.equal((await send({}, JSON.stringify(script))).status, 401);
	assert.equal((await send({ Authorization: 'Basic id' }, JSON.stringify(script))).status, 401);
	assert.equal((await send(auth, 'broken')).status, 400);
	assert.equal((await send(auth, JSON.stringify({ ...script, voice: 'nova' }))).status, 400);
	assert.equal((await send(auth, JSON.stringify({ ...script, input: 'x'.repeat(5001) }))).status, 400);
	assert.equal(outbound.mock.callCount(), 0);
});

test('web playback uses only the selected Lokutor key and voice and decodes one complete file', async (t) => {
	const stop = new AbortController();
	const outbound = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
		assert.equal(url, '/api/tts/lokutor');
		assert.equal(new Headers(init.headers).get('authorization'), auth.Authorization);
		assert.deepEqual(JSON.parse(String(init.body)), script);
		assert.equal(init.signal, stop.signal);
		return new Response(audio);
	});
	const provider = new LokutorTTS({
		provider: 'lokutor', apiKey: 'own-key', voiceId: 'M3',
		model: 'foreign-model', speed: 1.5, baseUrl: 'https://wrong.example'
	});
	provider.getAudioContext = () => ({
		state: 'running',
		decodeAudioData: async (buffer: ArrayBuffer) => {
			assert.deepEqual(new Uint8Array(buffer), audio);
			return { duration: 1 };
		}
	} as unknown as AudioContext);
	const buffer = await provider.fetchAudioBuffer(script.input, {
		signal: stop.signal, voiceId: 'clone:unrelated', speed: 2
	});
	assert.equal(buffer.duration, 1);
	assert.equal(outbound.mock.callCount(), 1);
});

test('a missing key or a denied request never falls back to another provider', async (t) => {
	const outbound = t.mock.method(globalThis, 'fetch', async () => new Response('private', { status: 401 }));
	const none = new LokutorTTS({ provider: 'lokutor' });
	await assert.rejects(none.fetchAudioBuffer(script.input), /Enter a Lokutor API key/);
	assert.equal(outbound.mock.callCount(), 0);
	const denied = new LokutorTTS({ provider: 'lokutor', apiKey: 'bad' });
	await assert.rejects(denied.fetchAudioBuffer(script.input), /Check your Lokutor API key/);
	assert.equal(outbound.mock.callCount(), 1);
});
