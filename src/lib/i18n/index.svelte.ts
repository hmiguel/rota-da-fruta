import type { Species } from '../types.ts';
import en from './en.json';
import pt from './pt.json';

export type Lang = 'pt' | 'en';

const dicts: Record<Lang, Record<string, string>> = { pt, en };
/** The language comes from the URL (`/en/...` is English); the root layout sets it. */
export const i18n = $state({ lang: 'pt' as Lang });

export const htmlLang = (l: Lang) => (l === 'en' ? 'en' : 'pt-PT');

export function setLang(l: Lang): void {
	i18n.lang = l;
	if (typeof document !== 'undefined') document.documentElement.lang = htmlLang(l);
}

export function t(key: string, vars?: Record<string, string | number>): string {
	const s = dicts[i18n.lang][key] ?? key;
	return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Like `t` with a count: uses `<key>_one` when n is 1. */
export function tn(key: string, n: number): string {
	return t(n === 1 && `${key}_one` in dicts[i18n.lang] ? `${key}_one` : key, { n });
}

export function speciesName(s: Species): string {
	return i18n.lang === 'en' ? s.name_en : s.name_pt;
}

export function treeName(s: Species, n: number): string {
	return (i18n.lang === 'en' ? s.tree_en : s.tree_pt)[n === 1 ? 0 : 1];
}

export function speciesNote(s: Species): string {
	return i18n.lang === 'en' ? s.note_en : s.note_pt;
}

export function monthShort(m: number): string {
	return new Date(Date.UTC(2026, m - 1, 15)).toLocaleString(i18n.lang === 'en' ? 'en-GB' : 'pt-PT', {
		month: 'short',
		timeZone: 'UTC'
	});
}

/** "4,5 em 5": a star rating in words. */
export function ratingText(n: number): string {
	return t('review.rating_value', { n: n.toLocaleString(i18n.lang === 'en' ? 'en-GB' : 'pt-PT') });
}

const locale = () => (i18n.lang === 'en' ? 'en-GB' : 'pt-PT');
const LISBON = { timeZone: 'Europe/Lisbon' } as const;

/** "10 nov. 2026, 16:14", in Lisbon time. */
export const dateTimeText = (at: string) =>
	new Date(at).toLocaleString(locale(), {
		...LISBON,
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit'
	});

const lisbonDay = new Intl.DateTimeFormat('en-CA', { ...LISBON, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayNumber = (d: Date) => Date.parse(lisbonDay.format(d)) / 86_400_000;

/** "hoje", "3d", "3sem", "4m", "1a": how long ago, in as little as possible. */
export function agoText(at: string, now: Date): string {
	const days = Math.max(0, dayNumber(now) - dayNumber(new Date(at)));
	if (!days) return t('ago.today');
	if (days < 7) return t('ago.days', { n: days });
	if (days < 60) return t('ago.weeks', { n: Math.floor(days / 7) });
	if (days < 365) return t('ago.months', { n: Math.min(11, Math.floor(days / 30.4)) });
	return t('ago.years', { n: Math.floor(days / 365) });
}
