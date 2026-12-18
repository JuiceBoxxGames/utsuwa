// Match an input's maxlength in UTF-16 without leaving half an emoji or
// detaching an accent. Profile names must be possible to type back exactly.
export function namePrefix(name: string, limit = 64) {
	if (name.length <= limit) return name;
	if (typeof Intl.Segmenter === 'function') {
		const next = new Intl.Segmenter().segment(name).containing(limit);
		return name.slice(0, next?.index ?? limit).trimEnd();
	}
	return name.slice(0, limit).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
}
