import { expect, test } from 'vitest';
import { SPECIES } from '../../src/lib/species.ts';
import { fetchAllPorto, toPortoFeature, type PortoFeature } from './porto.ts';

const f = (sp: unknown, coords: [number, number] | null = [-8.62, 41.15], extra = {}) =>
	({
		type: 'Feature',
		geometry: coords && { type: 'Point', coordinates: coords },
		properties: { objectid: 812, esp_nomecientifico: sp, cald_arruamento: 'Rua do Dr. Sousa Rosa', ...extra }
	}) as PortoFeature;

test('maps an edible Porto tree', () => {
	const t = toPortoFeature(f('Arbutus unedo', [-8.6611767795, 41.1547063161]), SPECIES)!;
	expect(t.properties).toEqual({ id: 'porto:812', species: 'strawberry_tree', address: 'Rua do Dr. Sousa Rosa', parish: null, source: 'city' });
	expect(t.geometry.coordinates).toEqual([-8.661177, 41.154706]);
});

test('matches the misspelt mandarin name used in Porto', () => {
	expect(toPortoFeature(f('Citrus reticulada var. blanco'), SPECIES)?.properties.species).toBe('mandarin');
});

test('drops toxic, ornamental, genus-only and unknown species', () => {
	for (const sp of ['Pinus pinea', 'Tilia platyphyllos', 'Prunus spp.', null])
		expect(toPortoFeature(f(sp), SPECIES), String(sp)).toBeNull();
});

test('drops bad geometry, outside Porto and missing id', () => {
	expect(toPortoFeature(f('Ficus carica', null), SPECIES)).toBeNull();
	expect(toPortoFeature(f('Ficus carica', [-9.14, 38.72]), SPECIES)).toBeNull();
	expect(toPortoFeature(f('Ficus carica', [NaN, 41.15]), SPECIES)).toBeNull();
	expect(toPortoFeature(f('Ficus carica', undefined, { objectid: null }), SPECIES)).toBeNull();
});

const res = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response;

test('pages through the layer until the last short page', async () => {
	const offsets: string[] = [];
	const fetchFn = (async (u: string) => {
		offsets.push(new URL(u).searchParams.get('resultOffset')!);
		const n = offsets.length === 1 ? 5000 : 3;
		return res({ properties: { exceededTransferLimit: n === 5000 }, features: Array.from({ length: n }, () => f('Ficus carica')) });
	}) as typeof fetch;
	expect(await fetchAllPorto(fetchFn)).toHaveLength(5003);
	expect(offsets).toEqual(['0', '5000']);
});

test('fails clearly on HTTP or query errors', async () => {
	await expect(fetchAllPorto((async () => res({}, false)) as typeof fetch)).rejects.toThrow(/500/);
	await expect(fetchAllPorto((async () => res({ error: { message: 'Invalid query' } })) as typeof fetch)).rejects.toThrow(/Invalid query/);
});

test('keeps Citrus sp. as the generic citrus entry', () => {
	expect(toPortoFeature(f('Citrus sp.'), SPECIES)?.properties.species).toBe('citrus');
});
