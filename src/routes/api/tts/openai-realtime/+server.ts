import type { RequestHandler } from './$types';
import { proxyOpenAISession } from '$lib/services/tts/openai-session';

export const POST: RequestHandler = ({ request }) => proxyOpenAISession(request);
