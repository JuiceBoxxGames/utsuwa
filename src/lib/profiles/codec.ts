// IndexedDB holds dates and optional fields which plain JSON loses. Type tags
// live outside the user's data, even for arbitrary persona extension fields.
type Packed = string | number | boolean | null | ['date', string] | ['missing'] |
	['array', Packed[]] | ['object', [string, Packed][]];

function pack(value: unknown): Packed {
	if (value === undefined) return ['missing'];
	if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
	if (typeof value === 'number' && Number.isFinite(value)) return value;
	if (value instanceof Date) return ['date', value.toISOString()];
	if (Array.isArray(value)) return ['array', value.map(pack)];
	if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
		return ['object', Object.entries(value).map(([key, v]) => [key, pack(v)])];
	}
	throw new Error('Unsupported value in recovery copy');
}

function unpack(value: Packed): unknown {
	if (!Array.isArray(value)) return value;
	switch (value[0]) {
		case 'missing': return undefined;
		case 'date': return new Date(value[1]);
		case 'array': return value[1].map(unpack);
		case 'object': return Object.fromEntries(value[1].map(([key, item]) => [key, unpack(item)]));
		default: throw new Error('Unknown recovery data');
	}
}

export const encodeRecord = (value: unknown) => new TextEncoder().encode(JSON.stringify(pack(value)));
export const decodeRecord = (bytes: Uint8Array) => unpack(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
