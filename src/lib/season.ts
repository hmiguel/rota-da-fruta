import type { Region, Report, Season, Species, Status } from './types.ts';

export const REPORT_TTL_DAYS = 14;

const monthFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', month: 'numeric' });

const lisbonYearMonth = new Intl.DateTimeFormat('en-CA', {
	timeZone: 'Europe/Lisbon',
	year: 'numeric',
	month: '2-digit'
});

export function lisbonMonth(d: Date): number {
	return Number(monthFormat.format(d));
}

export function inMonths(months: number[], m: number): boolean {
	return months.includes(m);
}

/** The ripening months for a region, falling back to the default (Lisbon) ones. */
export function seasonFor(sp: Species, region: Region = 'south'): Season {
	return sp.regions?.[region] ?? sp;
}

/** A report fresher than REPORT_TTL_DAYS overrides the ripening calendar. */
export function seasonStatus(sp: Species, now: Date, latest?: Report | null, region: Region = 'south'): Status {
	if (latest) {
		const age = now.getTime() - new Date(latest.at).getTime();
		if (age >= 0 && age <= REPORT_TTL_DAYS * 86_400_000) {
			if (latest.kind === 'ripe') return 'ripe';
			if (latest.kind === 'picked' || latest.kind === 'unripe') return 'picked';
		}
	}
	const m = lisbonMonth(now);
	const { ripe } = seasonFor(sp, region);
	if (inMonths(ripe, m)) return 'in_season';
	if (inMonths(ripe, (m % 12) + 1)) return 'soon';
	return 'out';
}

export function isPickable(s: Status): boolean {
	return s === 'ripe' || s === 'in_season';
}

/**
 * The year a harvest ends in. Each one starts when the last ends, so what was said about a tree in an
 * earlier harvest can be told apart. Fruit that ripens all year goes by its best months.
 */
export function harvestYear(sp: Species, at: Date, region: Region = 'south'): number {
	const { ripe, peak } = seasonFor(sp, region);
	const months = ripe.length < 12 ? ripe : peak;
	const last = months.find((m) => !months.includes((m % 12) + 1)) ?? 12;
	const [year, month] = lisbonYearMonth.format(at).split('-').map(Number);
	return month <= last ? year : year + 1;
}
