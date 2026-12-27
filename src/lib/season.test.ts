import { expect, test } from 'vitest';
import { harvestYear, isPickable, lisbonMonth, seasonStatus } from './season.ts';
import { speciesById } from './species.ts';

const olive = speciesById('olive')!;
const fig = speciesById('fig')!;
const orange = speciesById('orange')!;
const loquat = speciesById('loquat')!;

test('calendar', () => {
	expect(seasonStatus(fig, new Date('2026-08-10T12:00Z'))).toBe('in_season');
	expect(seasonStatus(fig, new Date('2026-11-15T12:00Z'))).toBe('out');
	expect(seasonStatus(loquat, new Date('2026-03-15T12:00Z'))).toBe('soon');
});

test('wraps across new year', () => {
	expect(seasonStatus(olive, new Date('2027-01-10T12:00Z'))).toBe('in_season');
	expect(seasonStatus(orange, new Date('2026-11-20T12:00Z'))).toBe('soon');
	expect(seasonStatus(orange, new Date('2027-01-20T12:00Z'))).toBe('in_season');
});

test('uses Lisbon month, not UTC', () => {
	expect(lisbonMonth(new Date('2026-07-31T23:30:00Z'))).toBe(8); // Lisbon is UTC+1 in summer
	expect(lisbonMonth(new Date('2026-12-31T23:30:00Z'))).toBe(12); // UTC+0 in winter
});

test('fresh reports override calendar; stale ones do not', () => {
	const now = new Date('2026-11-15T12:00Z');
	expect(seasonStatus(fig, now, { kind: 'ripe', at: '2026-11-10T09:00Z' })).toBe('ripe');
	expect(seasonStatus(olive, now, { kind: 'picked', at: '2026-11-14T09:00Z' })).toBe('picked');
	expect(seasonStatus(olive, now, { kind: 'unripe', at: '2026-11-14T09:00Z' })).toBe('picked');
	expect(seasonStatus(olive, now, { kind: 'picked', at: '2026-10-01T09:00Z' })).toBe('in_season');
	expect(seasonStatus(olive, now, { kind: 'gone', at: '2026-11-14T09:00Z' })).toBe('in_season');
});

test('isPickable', () => {
	expect(isPickable('ripe')).toBe(true);
	expect(isPickable('in_season')).toBe(true);
	expect(isPickable('soon')).toBe(false);
	expect(isPickable('picked')).toBe(false);
	expect(isPickable('out')).toBe(false);
});

test('the north has its own months where they differ a lot, otherwise Lisbon ones', async () => {
	const { seasonFor } = await import('./season.ts');
	const april = new Date('2026-04-15T12:00Z');
	expect(seasonStatus(loquat, april)).toBe('in_season');
	expect(seasonStatus(loquat, april, null, 'north')).toBe('soon');
	expect(seasonFor(loquat, 'north').ripe).toEqual([5, 6, 7]);
	expect(seasonFor(olive, 'north')).toBe(olive);
	expect(seasonStatus(olive, new Date('2026-11-15T12:00Z'), null, 'north')).toBe('in_season');
});

test('a harvest runs from the end of one season to the end of the next', () => {
	const year = (sp: typeof fig, at: string) => harvestYear(sp, new Date(at));
	// Figs: June to September.
	expect(year(fig, '2026-07-10T12:00Z')).toBe(2026);
	expect(year(fig, '2026-09-30T12:00Z')).toBe(2026);
	expect(year(fig, '2026-10-02T12:00Z')).toBe(2027);
	// Oranges: December to April, so December belongs with the next spring.
	expect(year(orange, '2026-12-20T12:00Z')).toBe(2027);
	expect(year(orange, '2027-04-20T12:00Z')).toBe(2027);
	expect(year(orange, '2027-05-02T12:00Z')).toBe(2028);
	// Lemons ripen all year: their best months, January to March, mark the season.
	expect(year(speciesById('lemon')!, '2026-12-27T12:00Z')).toBe(2027);
	expect(year(speciesById('lemon')!, '2026-03-20T12:00Z')).toBe(2026);
	// Midnight in Lisbon, not UTC.
	expect(year(fig, '2026-09-30T23:30:00Z')).toBe(2027);
});
