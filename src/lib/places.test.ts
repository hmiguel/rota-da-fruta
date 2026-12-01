import { expect, test } from 'vitest';
import { buildPlaces, cityOf, searchPlaces } from './places.ts';

const tree = (lng: number, lat: number, address: string | null, parish: string | null = null) => ({
	type: 'Feature' as const,
	geometry: { type: 'Point' as const, coordinates: [lng, lat] },
	properties: { id: `${lng},${lat}`, species: 'fig', address, parish, source: 'city' as const }
});

const trees = [
	tree(-9.14, 38.72, 'Rua da Palma', 'Arroios'),
	tree(-9.13, 38.73, 'Rua da Palma', 'Arroios'),
	tree(-9.15, 38.71, 'Avenida da Liberdade', 'Santo António'),
	tree(-8.66, 41.15, 'Rua do Dr. Sousa Rosa'),
	tree(-8.65, 40.64, 'Rua de Aveiro') // outside every city: ignored
];
const places = buildPlaces(trees);

test('tells which city a point is in', () => {
	expect(cityOf([-9.14, 38.72])).toBe('lisbon');
	expect(cityOf([-9.42, 38.7])).toBe('cascais');
	expect(cityOf([-8.61, 41.15])).toBe('porto');
	expect(cityOf([-8.65, 40.64])).toBeNull();
});

test('groups trees into cities, parishes and streets with the box around them', () => {
	const palma = places.find((p) => p.name === 'Rua da Palma')!;
	expect(palma).toEqual({
		kind: 'street',
		name: 'Rua da Palma',
		city: 'lisbon',
		bbox: [-9.14, 38.72, -9.13, 38.73],
		count: 2
	});
	expect(places.find((p) => p.kind === 'city' && p.city === 'lisbon')?.count).toBe(3);
	expect(places.find((p) => p.name === 'Arroios')?.kind).toBe('parish');
	expect(places.some((p) => p.name === 'Rua de Aveiro')).toBe(false);
});

test('finds places by start of name or of a word, ignoring accents and case', () => {
	expect(searchPlaces(places, 'arroi').map((p) => p.name)).toEqual(['Arroios']);
	expect(searchPlaces(places, 'liberdade').map((p) => p.name)).toEqual(['Avenida da Liberdade']);
	expect(searchPlaces(places, 'santo antonio').map((p) => p.name)).toEqual(['Santo António']);
	expect(searchPlaces(places, 'porto').map((p) => p.kind)).toEqual(['city']);
	expect(searchPlaces(places, 'lisbon')[0]).toMatchObject({ kind: 'city', name: 'Lisboa' });
});

test('needs two letters and puts cities and parishes before streets', () => {
	expect(searchPlaces(places, 'r')).toEqual([]);
	const ru = searchPlaces(places, 'ru');
	expect(ru.map((p) => p.name)).toEqual(['Rua da Palma', 'Rua do Dr. Sousa Rosa']);
	expect(searchPlaces(places, 'lis')[0]).toMatchObject({ kind: 'city', name: 'Lisboa' });
});

test('finds a city by its Portuguese name, English name or alias', () => {
	const city = (q: string) => searchPlaces(places, q).find((p) => p.kind === 'city')?.name;
	expect(city('lisboa')).toBe('Lisboa');
	expect(city('lisbon')).toBe('Lisboa');
	expect(city('porto')).toBe('Porto');
	expect(city('oporto')).toBe('Porto');
});
