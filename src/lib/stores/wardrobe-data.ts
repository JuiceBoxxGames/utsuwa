export type LookDetails = {
	name: string;
	description: string;
	toneHint: string;
	enabled: boolean;
};

export interface Look extends LookDetails {
	id: string;
	baseId: string;
	heightWarning?: boolean;
	opfs?: boolean;
	deleting?: true;
}

export interface Wardrobe {
	version: 1;
	cooldown: number;
	looks: Look[];
}

export const emptyWardrobe = (): Wardrobe => ({ version: 1, cooldown: 3, looks: [] });
export const isLookId = (id: unknown): id is string =>
	typeof id === 'string' && id !== 'base' && /^[a-z0-9_-]{1,64}$/.test(id);

export function readWardrobe(raw: unknown): Wardrobe {
	if (raw === null) return emptyWardrobe();
	const data = raw as Wardrobe;
	if (data?.version !== 1 || !Array.isArray(data.looks) ||
		!Number.isInteger(data.cooldown) || data.cooldown < 0 || data.cooldown > 99) {
		throw new Error('Invalid wardrobe');
	}
	const ids = new Set<string>();
	for (const look of data.looks) {
		if (!isLookId(look?.id) || ids.has(look.id) || typeof look.baseId !== 'string' || !look.baseId ||
			typeof look.enabled !== 'boolean' || typeof look.name !== 'string' || !look.name.trim() ||
			(look.opfs !== undefined && typeof look.opfs !== 'boolean') ||
			(look.deleting !== undefined && look.deleting !== true) ||
			look.name.length > 64 || typeof look.description !== 'string' || look.description.length > 240 ||
			typeof look.toneHint !== 'string' || look.toneHint.length > 100) {
			throw new Error('Invalid look');
		}
		ids.add(look.id);
	}
	return data;
}

export interface LookPrompt {
	choices: { id: string; name: string; description: string }[];
	current?: string;
	toneHint?: string;
	remaining: number;
}

// Pass only consented text to the prompt builder. A manually selected private
// look contributes neither its ID nor its description or tone.
export function promptForLooks(looks: Look[], active: string, remaining: number): LookPrompt | undefined {
	const enabled = looks.filter(look => look.enabled && !look.deleting);
	if (!enabled.length) return;
	const worn = enabled.find(look => look.id === active);
	return {
		choices: enabled.map(({ id, name, description }) => ({ id, name, description })),
		current: active === 'base' ? 'base' : worn?.id,
		toneHint: worn?.toneHint || undefined,
		remaining
	};
}

export function canChooseLook(prompt: LookPrompt | undefined, id: string | undefined): id is string {
	return !!prompt && !prompt.remaining && !!id && prompt.current !== id &&
		(id === 'base' || prompt.choices.some(choice => choice.id === id));
}
