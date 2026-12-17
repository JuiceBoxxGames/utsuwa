import { isTauri } from '@tauri-apps/api/core';
import { providerFetch } from '../platform/provider-fetch.ts';
import { LOKUTOR_BASE_URL } from '../providers/provider-defaults.ts';
import { getSharedAudioContext, type ITTSProvider, type TTSOptions, type StreamOptions } from './index.ts';
import { lokutorBody, lokutorSpeechRequest, LOKUTOR_VOICES } from './lokutor-api.ts';

export class LokutorTTS implements ITTSProvider {
	private key: string;
	private voice: string;
	readonly capabilities = { streaming: false, emotion: false, multilingual: false };

	constructor(options: TTSOptions) {
		this.key = options.apiKey?.trim() ?? '';
		this.voice = options.voiceId || LOKUTOR_VOICES[0].id;
	}

	getAudioContext() {
		return getSharedAudioContext();
	}

	async speak(text: string) {
		const context = this.getAudioContext();
		const buffer = await this.fetchAudioBuffer(text);
		const source = context.createBufferSource();
		source.buffer = buffer;
		const analyser = context.createAnalyser();
		analyser.fftSize = 256;
		source.connect(analyser);
		analyser.connect(context.destination);
		source.start();
		return { source, analyser };
	}

	async fetchAudioBuffer(text: string, options?: StreamOptions): Promise<AudioBuffer> {
		if (!this.key) throw new Error('Enter a Lokutor API key in Settings > TTS.');
		// Only the voice picked for Lokutor applies. The alternative voice in
		// an OmniVoice profile can be a local clone id.
		const body = lokutorBody(text, this.voice);
		const request = lokutorSpeechRequest(body, 'Bearer ' + this.key, options?.signal);
		const response = isTauri()
			? await providerFetch(LOKUTOR_BASE_URL + '/audio/speech', request)
			: await fetch('/api/tts/lokutor', request);
		if (!response.ok) {
			if (response.status === 401 || response.status === 403) throw new Error('Check your Lokutor API key and access.');
			if (response.status === 402) throw new Error('Check your Lokutor credit balance.');
			if (response.status === 429) throw new Error('Lokutor rate limit reached. Try again later.');
			throw new Error(`Lokutor speech failed (HTTP ${response.status}).`);
		}
		const bytes = await response.arrayBuffer();
		options?.signal?.throwIfAborted();
		const context = this.getAudioContext();
		if (context.state === 'suspended') await context.resume();
		return context.decodeAudioData(bytes);
	}
}
