import { expect, test } from 'vitest';
import { SPECIES } from '../../src/lib/species.ts';
import { fetchAllCascais, toCascaisFeature, type CascaisFeature } from './cascais.ts';

const f = (sp: unknown, coords: [number, number] | null = [-9.42, 38.7], extra = {}) =>
	({
		type: 'Feature',
		geometry: coords && { type: 'Point', coordinates: coords },
		properties: { numero_registo: 3961, nome_cientifico: sp, rua: 'Rua X', freguesia: 'U.F. Cascais e Estoril', ...extra }
	}) as CascaisFeature;

test('maps an edible Cascais tree', () => {
	const t = toCascaisFeature(f('Ficus carica', [-9.4300451234, 38.6962123]), SPECIES)!;
	expect(t.properties).toEqual({ id: 'cascais:3961', species: 'fig', address: 'Rua X', parish: 'U.F. Cascais e Estoril', source: 'city' });
	expect(t.geometry.coordinates).toEqual([-9.430045, 38.696212]);
});

test('maps hybrid names like Citrus x sinensis', () => {
	expect(toCascaisFeature(f('Citrus x sinensis'), SPECIES)?.properties.species).toBe('orange');
});

test('drops toxic, ornamental and unknown species', () => {
	for (const sp of ['Prunus cerasifera', 'Nerium oleander', 'Prunus laurocerasus', 'Pyrus calleryana var. chanticleer', 'Phoenix canariensis', 'Taxus baccata', null])
		expect(toCascaisFeature(f(sp), SPECIES), String(sp)).toBeNull();
});

test('drops bad geometry, outside Cascais and missing id', () => {
	expect(toCascaisFeature(f('Ficus carica', null), SPECIES)).toBeNull();
	expect(toCascaisFeature(f('Ficus carica', [-9.14, 38.72]), SPECIES)).toBeNull();
	expect(toCascaisFeature(f('Ficus carica', [NaN, 38.7]), SPECIES)).toBeNull();
	expect(toCascaisFeature(f('Ficus carica', undefined, { numero_registo: null }), SPECIES)).toBeNull();
});

const res = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response;

test('fetches the current GeoJSON resource from the package', async () => {
	const urls: string[] = [];
	const fetchFn = (async (u: string) => {
		urls.push(u);
		return urls.length === 1
			? res({ result: { resources: [{ format: 'CSV', url: 'a.csv' }, { format: 'GeoJSON', url: 'b.geojson' }] } })
			: res({ type: 'FeatureCollection', features: [f('Ficus carica')] });
	}) as typeof fetch;
	expect(await fetchAllCascais(fetchFn)).toHaveLength(1);
	expect(urls[1]).toBe('b.geojson');
});

test('fails clearly without a GeoJSON resource or on HTTP error', async () => {
	await expect(fetchAllCascais((async () => res({ result: { resources: [] } })) as typeof fetch)).rejects.toThrow(/no GeoJSON/);
	await expect(fetchAllCascais((async () => res({}, false)) as typeof fetch)).rejects.toThrow(/500/);
});
