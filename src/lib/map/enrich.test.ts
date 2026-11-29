import type { FeatureCollection, Point } from 'geojson';
import { expect, test } from 'vitest';
import { speciesById } from '../species.ts';
import type { TreeProps } from '../types.ts';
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
