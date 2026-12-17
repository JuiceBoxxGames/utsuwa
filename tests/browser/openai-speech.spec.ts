import { test, expect, type Page } from '@playwright/test';
import { openApp, selectOption, waitForHydration } from './helpers';

const model = 'gpt-realtime-2.1-mini';
const name = 'GPT Realtime 2.1 Mini';

async function savedProfile(page: Page) {
	await openApp(page);
	await page.evaluate(async () => {
		const modulesPath = '/src/lib/stores/modules.svelte.ts';
		const settingsPath = '/src/lib/stores/settings.svelte.ts';
		const { modulesStore } = await import(/* @vite-ignore */ modulesPath);
		const { settingsStore } = await import(/* @vite-ignore */ settingsPath);
		settingsStore.setProviderConfig('openai-tts', { apiKey: 'browser-test-only' });
		settingsStore.setCachedModels('openai-tts', [{ id: 'tts-1', name: 'TTS-1' }]);
		await modulesStore.setModuleSettings('speech', {
			activeProvider: 'openai-tts', activeVoiceId: 'nova'
		});
		await modulesStore.setModuleEnabled('speech', true);
	});
	await page.reload();
	await waitForHydration(page);
}

test('an implicit TTS-1 profile keeps its voice until the user picks a Realtime voice', async ({ page }) => {
	await page.clock.setFixedTime(new Date('2026-12-15T00:00:00Z'));
	await savedProfile(page);
	await expect(page.getByText(/OpenAI retires this voice model/)).toBeVisible();
	await page.goto('/app/settings/tts');
	await waitForHydration(page);
	const voice = page.locator('#openai-voice');
	await expect(voice).toHaveText('Nova');
	await page.route('**/api/providers/models', (route) =>
		route.fulfill({ json: { models: [{ id: model, name }] } })
	);
	await page.locator('.model-dropdown-trigger').click();
	await page.locator('.model-item').filter({ hasText: name }).click();
	await expect(page.getByText(/This model does not support nova/)).toBeVisible();
	await expect(voice).toHaveText('Choose a voice');
	await voice.click();
	await expect(page.getByRole('option')).toHaveCount(10);
	await expect(page.getByRole('option', { name: /Nova|Onyx|Fable/ })).toHaveCount(0);
	await page.getByRole('option', { name: 'Cedar' }).click();
	await expect(page.getByText(/This model does not support/)).toHaveCount(0);
	await page.reload();
	await expect(voice).toHaveText('Cedar');
	await expect(page.locator('.model-dropdown-trigger')).toHaveText(name);
	await page.goto('/app');
	await waitForHydration(page);
	await expect(page.getByText(/OpenAI retires this voice model/)).toHaveCount(0);
});

test('after shutdown a refresh leaves the saved choice alone and text chat remains usable', async ({ page }) => {
	await page.clock.setFixedTime(new Date('2027-01-07T00:00:00Z'));
	await savedProfile(page);
	await expect(page.getByText(/OpenAI retired this voice model/)).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeEnabled();
	await page.goto('/app/settings/tts');
	await waitForHydration(page);
	await page.route('**/api/providers/models', (route) => route.fulfill({ json: { models: [{ id: model, name }] } }));
	const refreshed = page.waitForResponse('**/api/providers/models');
	await page.getByRole('button', { name: 'Refresh models' }).click();
	await refreshed;
	await expect(page.getByText(/OpenAI retired this voice model/)).toBeVisible();
	await page.locator('.model-dropdown-trigger').click();
	await expect(page.locator('.model-item .model-name')).toHaveText([name]);
});

test('onboarding defaults a new OpenAI speech profile to Realtime', async ({ page }) => {
	await page.route('**/api/providers/models', (route) => route.fulfill({ json: { models: [{ id: model, name }] } }));
	await openApp(page, {}, false);
	const dialog = page.getByRole('dialog', { name: 'Set up your companion' });
	await dialog.getByRole('button', { name: 'Get started' }).click();
	const next = dialog.getByRole('button', { name: 'Next', exact: true });
	await next.click();
	await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Mika');
	await next.click();
	await dialog.getByRole('button', { name: /^Companion A friendly/ }).click();
	await next.click();
	await dialog.getByRole('button', { name: 'Set up later', exact: true }).click();
	await dialog.getByRole('switch', { name: 'Spoken replies' }).check();
	await dialog.locator('.dropdown-trigger').click();
	await page.getByRole('menuitem', { name: 'OpenAI TTS', exact: true }).click();
	await dialog.getByLabel('Voice API key').fill('browser-test-only');
	await expect(dialog.locator('.model-dropdown-trigger')).toHaveText(name);
	await expect(dialog.locator('#openai-voice')).toHaveText('Alloy');
	await selectOption(page, dialog.locator('#openai-voice'), 'marin');
	await expect(dialog.locator('#openai-voice')).toHaveText('Marin');
	await expect(next).toBeEnabled();
});

test('queued Realtime replies drive the analyser and Stop closes a pending reading', async ({ page }) => {
	const scripts: string[] = [];
	let closed = 0;
	await page.route('**/api/tts/openai-realtime', (route) => {
		expect(route.request().postDataJSON()).toEqual({ voice: 'cedar' });
		expect(route.request().headers().authorization).toBe('Bearer browser-test-only');
		return route.fulfill({ json: { value: 'ek_browser' } });
	});
	await page.routeWebSocket('wss://api.openai.com/**', (socket) => {
		socket.onClose(() => { closed++; });
		socket.onMessage((raw) => {
			const request = JSON.parse(String(raw));
			const content = request.response.input[0].content[0].text;
			const { response_text: script } = JSON.parse(content);
			scripts.push(script);
			if (script === 'Stop here.') return;
			socket.send(JSON.stringify({ type: 'response.output_audio.delta', delta: Buffer.alloc(9600).toString('base64') }));
			socket.send(JSON.stringify({ type: 'response.output_audio_transcript.done', transcript: script }));
			socket.send(JSON.stringify({ type: 'response.done', response: { status: 'completed' } }));
		});
		socket.send(JSON.stringify({ type: 'session.created' }));
	});
	await openApp(page);
	await page.evaluate(async () => {
		const path = '/src/lib/services/tts/index.ts';
		const { unlockAudioContext } = await import(/* @vite-ignore */ path);
		window.addEventListener('click', unlockAudioContext, { once: true });
	});
	await page.getByRole('textbox', { name: 'Message', exact: true }).click();
	const playback = await page.evaluate(async (model) => {
		const path = '/src/lib/stores/tts.svelte.ts';
		const { ttsStore } = await import(/* @vite-ignore */ path);
		const options = { provider: 'openai-tts', apiKey: 'browser-test-only', model, voiceId: 'cedar', speed: 1.2 };
		const plays: boolean[] = [];
		const original = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...args) {
			plays.push(ttsStore.currentAnalyser instanceof AnalyserNode && Math.abs(this.playbackRate.value - 1.2) < 0.01);
			return original.apply(this, args);
		};
		try {
			await Promise.all([ttsStore.speak('One. Two?', options), ttsStore.speak('Three!', options)]);
			void ttsStore.speak('Stop here.', options);
			return { plays, error: ttsStore.lastError };
		} finally {
			AudioBufferSourceNode.prototype.start = original;
		}
	}, model);
	expect(playback).toEqual({ plays: [true, true], error: null });
	await expect.poll(() => scripts).toEqual(['One. Two?', 'Three!', 'Stop here.']);
	await page.evaluate(async () => {
		const path = '/src/lib/stores/tts.svelte.ts';
		const { ttsStore } = await import(/* @vite-ignore */ path);
		ttsStore.stop();
	});
	await expect.poll(() => closed).toBe(3);
});
