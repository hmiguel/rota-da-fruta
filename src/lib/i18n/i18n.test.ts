import { afterEach, expect, test } from 'vitest';
import en from './en.json';
import pt from './pt.json';
import { i18n, monthShort, setLang, t, agoText, dateTimeText } from './index.svelte.ts';

afterEach(() => setLang('pt'));

test('pt and en have identical keys', () => {
	expect(Object.keys(en).sort()).toEqual(Object.keys(pt).sort());
});

test('defaults to pt and switches to en', () => {
	expect(i18n.lang).toBe('pt');
	const ptRipe = t('status.ripe');
	setLang('en');
	expect(t('status.ripe')).not.toBe(ptRipe);
});

test('missing key returns the key', () => {
	expect(t('nope')).toBe('nope');
});

test('interpolates variables', () => {
	expect(t('panel.nearby', { n: 3 })).toContain('3');
});

test('month names follow language', () => {
	setLang('en');
	expect(monthShort(1).toLowerCase()).toContain('jan');
	setLang('pt');
	expect(monthShort(2).toLowerCase()).toContain('fev');
});

test('setLang survives localStorage throwing', () => {
	const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		get() {
			throw new Error('blocked');
		}
	});
	try {
		expect(() => setLang('en')).not.toThrow();
		expect(i18n.lang).toBe('en');
	} finally {
		if (desc) Object.defineProperty(globalThis, 'localStorage', desc);
		else delete (globalThis as { localStorage?: unknown }).localStorage;
	}
});

test('etiquette states the Lisbon rule: no climbing or beating trees', () => {
	expect(t('sheet.etiquette')).toMatch(/não suba.*vareje/i);
	setLang('en');
	expect(t('sheet.etiquette')).toMatch(/climb.*beat/i);
});

test('tree counts are singular for one', async () => {
	const { tn } = await import('./index.svelte.ts');
	expect(tn('panel.trees', 1)).toBe('1 árvore');
	expect(tn('panel.trees', 3)).toBe('3 árvores');
	setLang('en');
	expect(tn('panel.trees', 1)).toBe('1 tree');
});

test('no dashes in user-facing text (informal writing does not use them)', async () => {
	const { SPECIES } = await import('../species.ts');
	const texts = [
		...Object.values(pt),
		...Object.values(en),
		...SPECIES.flatMap((s) => [s.note_pt, s.note_en, s.name_pt, s.name_en])
	];
	for (const s of texts) expect(s, s).not.toMatch(/[—–]/);
});

test('treeName picks singular or plural in the current language', async () => {
	const { treeName } = await import('./index.svelte.ts');
	const { speciesById } = await import('../species.ts');
	const loquat = speciesById('loquat')!;
	expect(treeName(loquat, 1)).toBe('nespereira');
	expect(treeName(loquat, 250)).toBe('nespereiras');
	setLang('en');
	expect(treeName(loquat, 2)).toBe('loquat trees');
});

test('copy is city-neutral: no title or description ties the site to one city', async () => {
	const pt = (await import('./pt.json')).default as Record<string, string>;
	const en = (await import('./en.json')).default as Record<string, string>;
	const neutral = [
		'seo.home_title',
		'seo.fruit_title',
		'seo.calendar_title',
		'calendar.title',
		'fruit.where',
		'about.body',
		'welcome.lead',
		'map.label'
	];
	for (const k of neutral) {
		expect(pt[k], k).not.toMatch(/Lisboa|Porto|Cascais/);
		expect(en[k], k).not.toMatch(/Lisbon|Porto|Cascais/);
	}
});

test('the data credits name every city council in the registry, with its licence', async () => {
	const pt = (await import('./pt.json')).default as Record<string, string>;
	const en = (await import('./en.json')).default as Record<string, string>;
	const { CITIES } = await import('../cities.ts');
	for (const c of CITIES) {
		expect(pt['about.credit'], c.id).toContain(c.council);
		expect(en['about.source'], c.id).toContain(c.name.en);
		if (c.licence)
			for (const k of ['about.credit', 'about.source']) {
				expect(pt[k], `${k} ${c.id}`).toContain(c.licence);
				expect(en[k], `${k} ${c.id}`).toContain(c.licence);
			}
	}
});

test('dates and times are in Lisbon', () => {
	setLang('pt');
	expect(dateTimeText('2026-11-10T16:14:00Z')).toBe('10/11/2026, 16:14');
	setLang('en');
	expect(dateTimeText('2026-07-01T23:30:00Z')).toBe('2 Jul 2026, 00:30');
});

test('says how long ago in as little as possible, counting days in Lisbon', () => {
	const now = new Date('2026-07-02T08:00:00Z');
	const ago = (at: string) => agoText(at, now);
	setLang('pt');
	expect(ago('2026-07-01T23:30:00Z')).toBe('hoje'); // 00:30 on July 2 in Lisbon
	expect(ago('2026-07-03T12:00:00Z')).toBe('hoje'); // a phone with a slow clock
	expect(ago('2026-07-01T12:00:00Z')).toBe('1d');
	expect(ago('2026-06-26T12:00:00Z')).toBe('6d');
	expect(ago('2026-06-25T12:00:00Z')).toBe('1sem');
	expect(ago('2026-06-05T12:00:00Z')).toBe('3sem');
	expect(ago('2026-05-01T12:00:00Z')).toBe('2m');
	expect(ago('2025-07-05T12:00:00Z')).toBe('11m');
	expect(ago('2025-07-02T12:00:00Z')).toBe('1a');
	expect(ago('2024-05-02T12:00:00Z')).toBe('2a');
	setLang('en');
	expect(
		['2026-07-02', '2026-07-01', '2026-06-05', '2026-05-01', '2025-07-02'].map((d) => ago(`${d}T07:00:00Z`))
	).toEqual(['today', '1d', '3w', '2mo', '1y']);
});
