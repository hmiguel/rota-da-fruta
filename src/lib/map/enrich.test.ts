import type { FeatureCollection, Point } from 'geojson';
import { expect, test } from 'vitest';
import { speciesById } from '../species.ts';
import type { Report, TreeProps } from '../types.ts';
import type { Warning } from '../submissions.ts';
import { OUT_COLOR, enrich } from './enrich.ts';

const tree = (id: string, species: string) => ({
	type: 'Feature' as const,
	geometry: { type: 'Point' as const, coordinates: [-9.14, 38.72] },
	properties: { id, species, address: null, parish: null, source: 'city' as const }
});
const fc: FeatureCollection<Point, TreeProps> = {
	type: 'FeatureCollection',
	features: [tree('a', 'fig'), tree('b', 'persimmon')]
};

test('enrich marks November fig out and persimmon in season', () => {
	const [fig, persimmon] = enrich(fc, new Date('2026-11-15T12:00Z')).features.map((f) => f.properties);
	expect(fig).toMatchObject({ id: 'a', status: 'out', pickable: false, color: OUT_COLOR });
	expect(persimmon).toMatchObject({
		id: 'b',
		status: 'in_season',
		pickable: true,
		color: speciesById('persimmon')!.color
	});
});

test('enrich drops trees whose species id is unknown', () => {
	const bad = { ...fc, features: [...fc.features, tree('c', 'dragonfruit')] };
	expect(enrich(bad, new Date('2026-11-15T12:00Z')).features).toHaveLength(2);
});

test('enrich uses the northern calendar for trees in Porto', () => {
	const porto = { ...tree('p', 'loquat'), geometry: { type: 'Point' as const, coordinates: [-8.61, 41.15] } };
	const both = { ...fc, features: [tree('l', 'loquat'), porto] };
	const [lisbon, north] = enrich(both, new Date('2026-04-15T12:00Z')).features.map((f) => f.properties.status);
	expect(lisbon).toBe('in_season');
	expect(north).toBe('soon');
});

const november = new Date('2026-11-15T12:00Z');
const reports = (latest: [string, Report][], warnings: [string, Warning][] = []) => ({
	latest: new Map(latest),
	warnings: new Map(warnings)
});

test('enrich lets a fresh approved report override the calendar', () => {
	const r = reports([
		['a', { kind: 'ripe', at: '2026-11-14T09:00Z' }],
		['b', { kind: 'picked', at: '2026-11-14T09:00Z' }]
	]);
	const [fig, persimmon] = enrich(fc, november, r).features.map((f) => f.properties);
	expect(fig).toMatchObject({
		status: 'ripe',
		pickable: true,
		color: speciesById('fig')!.color
	});
	expect(persimmon).toMatchObject({ status: 'picked', pickable: false, color: OUT_COLOR });
});

test('enrich ignores reports older than 14 days', () => {
	const r = reports([['b', { kind: 'picked', at: '2026-10-31T09:00Z' }]]);
	expect(enrich(fc, november, r)).toEqual(enrich(fc, november));
});

test('enrich keeps a tree reported as gone on the map, with a warning', () => {
	const warning: Warning = { kind: 'gone', at: '2026-01-14T09:00Z' };
	const [fig, persimmon] = enrich(fc, november, reports([], [['b', warning]])).features.map((f) => f.properties);
	expect(fig).not.toHaveProperty('warning');
	expect(persimmon).toMatchObject({ status: 'in_season', pickable: true, warning: 'gone', warnedAt: warning.at });
	expect(enrich(fc, november, null)).toEqual(enrich(fc, november));
});
