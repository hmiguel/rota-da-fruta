import { expect, test } from 'vitest';
import { SPECIES } from '../../src/lib/species.ts';
import { fetchAllCoimbra, toCoimbraFeature, type CoimbraFeature } from './coimbra.ts';

const f = (sp: unknown, coords: [number, number] | null = [-8.43, 40.21], extra = {}) =>
	({
		type: 'Feature',
		geometry: coords && { type: 'Point', coordinates: coords },
		properties: { OBJECTID: 15161, NomeCientifico: sp, Arruamento: 'Rua da Sofia', Freguesia: 'Sé Nova, Santa Cruz, Almedina e São Bartolomeu', ...extra }
	}) as CoimbraFeature;

test('maps an edible Coimbra tree with its street and parish', () => {
	const t = toCoimbraFeature(f('Eriobotrya japonica', [-8.4445409809782479, 40.22641541689363]), SPECIES)!;
	expect(t.properties).toEqual({
		id: 'coimbra:15161',
		species: 'loquat',
		address: 'Rua da Sofia',
		parish: 'Sé Nova, Santa Cruz, Almedina e São Bartolomeu',
		source: 'city'
	});
	expect(t.geometry.coordinates).toEqual([-8.444541, 40.226415]);
});

test('matches the misspelt olive name used in Coimbra', () => {
	expect(toCoimbraFeature(f('Olea europea'), SPECIES)?.properties.species).toBe('olive');
});

test('drops ornamental, genus-only and unknown species', () => {
	for (const sp of ['Pyrus calleryana', 'Prunus serrulata', 'Prunus spp.', 'Populus nigra', null])
		expect(toCoimbraFeature(f(sp), SPECIES), String(sp)).toBeNull();
});

test('drops bad geometry, outside Coimbra and missing id', () => {
	expect(toCoimbraFeature(f('Ficus carica', null), SPECIES)).toBeNull();
	expect(toCoimbraFeature(f('Ficus carica', [-9.14, 38.72]), SPECIES)).toBeNull();
	expect(toCoimbraFeature(f('Ficus carica', [NaN, 40.21]), SPECIES)).toBeNull();
	expect(toCoimbraFeature(f('Ficus carica', undefined, { OBJECTID: null }), SPECIES)).toBeNull();
});

const res = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response;

test('pages through the layer 2000 at a time until the last short page', async () => {
	const offsets: string[] = [];
	const fetchFn = (async (u: string) => {
		offsets.push(new URL(u).searchParams.get('resultOffset')!);
		const n = offsets.length === 1 ? 2000 : 3;
		return res({ properties: { exceededTransferLimit: n === 2000 }, features: Array.from({ length: n }, () => f('Ficus carica')) });
	}) as typeof fetch;
	expect(await fetchAllCoimbra(fetchFn)).toHaveLength(2003);
	expect(offsets).toEqual(['0', '2000']);
});

test('fails clearly on HTTP or query errors', async () => {
	await expect(fetchAllCoimbra((async () => res({}, false)) as typeof fetch)).rejects.toThrow(/500/);
	await expect(fetchAllCoimbra((async () => res({ error: { message: 'Invalid query' } })) as typeof fetch)).rejects.toThrow(/Invalid query/);
});
