// Use stills on metered connections until the visitor chooses to play.
export function saveData() {
	const network = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
	return network?.saveData === true || matchMedia('(prefers-reduced-data: reduce)').matches;
}
