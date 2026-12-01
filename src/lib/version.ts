/**
 * Calendar version from a timestamp, in Lisbon time: `2026.12.01-1356`. Sorts by date, says how old
 * the running site is at a glance, and two deploys on one day still differ.
 */
export function calver(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '';
	const p = Object.fromEntries(
		new Intl.DateTimeFormat('en-GB', {
			timeZone: 'Europe/Lisbon',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		})
			.formatToParts(d)
			.map((x) => [x.type, x.value])
	);
	return `${p.year}.${p.month}.${p.day}-${p.hour}${p.minute}`;
}
