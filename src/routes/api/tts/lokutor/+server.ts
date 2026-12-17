import type { RequestHandler } from './$types';
import { lokutorProxy } from '$lib/services/tts/lokutor-proxy';

export const GET: RequestHandler = ({ request }) => lokutorProxy(request);
export const POST: RequestHandler = ({ request }) => lokutorProxy(request);
