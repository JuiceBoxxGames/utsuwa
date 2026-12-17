// The original is a binding to the released stores. It never changes with the
// companion's display name and never becomes a slot for a different companion.
export const ORIGINAL = 'original';
export const isProfileId = (id: unknown): id is string =>
	typeof id === 'string' && (id === ORIGINAL || /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id));

export interface Profile {
	id: string;
	name: string;
	avatar?: string;
	archived?: boolean;
}

export interface Catalog {
	version: 1;
	revision: number;
	active: string;
	activation: string;
	profiles: Profile[];
}

export type ProfileChange =
	| { type: 'add'; profile: Profile }
	| { type: 'rename'; id: string; name: string }
	| { type: 'activate' | 'archive' | 'restore' | 'remove'; id: string };

export function catalogFor(name: string, avatar?: string): Catalog {
	return {
		version: 1, revision: 0, active: ORIGINAL, activation: '',
		profiles: [{ id: ORIGINAL, name: name.trim() || 'Utsuwa', avatar }]
	};
}

export const sameName = (a: string, b: string) =>
	a.trim().normalize('NFKC').toLowerCase() === b.trim().normalize('NFKC').toLowerCase();

export function parseCatalog(value: unknown): Catalog {
	const c = value as Catalog;
	if (c?.version !== 1 || !Number.isSafeInteger(c.revision) || c.revision < 0 ||
		typeof c.activation !== 'string' || !Array.isArray(c.profiles)) throw new Error('Invalid directory');
	const ids = new Set<string>();
	for (const p of c.profiles) {
		if (!isProfileId(p?.id) || ids.has(p.id) || typeof p.name !== 'string' || !p.name.trim() ||
			(p.avatar !== undefined && typeof p.avatar !== 'string') ||
			(p.archived !== undefined && typeof p.archived !== 'boolean')) throw new Error('Invalid profile');
		ids.add(p.id);
	}
	if (!ids.has(ORIGINAL) || !c.profiles.some(p => p.id === c.active && !p.archived)) {
		throw new Error('Missing active profile');
	}
	return c;
}

export function updateCatalog(catalog: Catalog, change: ProfileChange): Catalog {
	const next = structuredClone(catalog);
	const id = change.type === 'add' ? change.profile.id : change.id;
	const current = next.profiles.find(p => p.id === id);
	if (change.type === 'add' ? !!current : !current) throw new Error('Unknown or duplicate profile');
	if (change.type === 'add' || change.type === 'rename') {
		const name = (change.type === 'add' ? change.profile.name : change.name).trim();
		if (!name || name.length > 64 || next.profiles.some(p => p.id !== id && sameName(p.name, name))) {
			throw new Error('Invalid profile name');
		}
		if (change.type === 'add') next.profiles.push({ ...change.profile, name });
		else current!.name = name;
	}
	if (change.type === 'activate' || change.type === 'add') {
		next.active = id;
		next.activation = crypto.randomUUID();
	} else if (change.type === 'archive' || change.type === 'restore') {
		current!.archived = change.type === 'archive';
	} else if (change.type === 'remove') {
		if (!current?.archived || id === ORIGINAL) throw new Error('Protected profile');
		next.profiles = next.profiles.filter(p => p.id !== id);
	}
	next.revision++;
	return parseCatalog(next);
}

export function availableName(suggested: string, profiles: Profile[]) {
	const name = (suggested.trim() || 'Utsuwa').slice(0, 64);
	let candidate = name;
	for (let n = 2; profiles.some(profile => sameName(profile.name, candidate)); n++) {
		const suffix = ' ' + n;
		candidate = name.slice(0, 64 - suffix.length) + suffix;
	}
	return candidate;
}
