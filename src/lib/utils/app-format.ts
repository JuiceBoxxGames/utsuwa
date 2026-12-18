import { getLocale } from '$lib/paraglide/runtime';

// A user can choose an app language independently of the system language.
// Keep the device's time zone and show seconds to distinguish nearby backups.
export function appDateTime(value: number | Date) {
	return new Date(value).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'medium' });
}

export function appFileSize(bytes: number) {
	const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte'];
	const index = bytes >= 1e9 ? 3 : bytes >= 1e6 ? 2 : bytes >= 1e3 ? 1 : 0;
	return new Intl.NumberFormat(getLocale(), {
		style: 'unit', unit: units[index], maximumFractionDigits: 1
	}).format(bytes / 1000 ** index);
}
