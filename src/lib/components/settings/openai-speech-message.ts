import { m } from '$lib/paraglide/messages';
import type { openAISpeechNotice } from '$lib/services/tts/openai-speech';

export function openAISpeechMessage(notice: ReturnType<typeof openAISpeechNotice>, voice?: string) {
	if (notice === 'legacy') return m.app_set_openai_legacy();
	if (notice === 'retired') return m.app_set_openai_retired();
	if (notice === 'voice') return m.app_set_openai_voice({ voice: voice ?? '' });
	return null;
}
