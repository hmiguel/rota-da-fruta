import { expect, test } from 'vitest';
import { SERVICE_BBOX, inBBox, inServiceArea } from './geo.ts';

test('service area covers Lisbon, Cascais, Porto and Coimbra, not the land between', () => {
	for (const p of [
		[-9.42, 38.7],
		[-9.14, 38.72],
		[-8.61, 41.15]
	]) {
		expect(inServiceArea(p), String(p)).toBe(true);
		expect(inBBox(p, SERVICE_BBOX), String(p)).toBe(true);
	}
	expect(inServiceArea([-8.43, 40.2])).toBe(true); // Coimbra
	expect(inServiceArea([-8.65, 40.64])).toBe(false); // Aveiro
	expect(inServiceArea([-7.9, 37.0])).toBe(false); // Faro
});

test('the map starts framed on Lisbon, not the whole service area', async () => {
	const { START_BBOX } = await import('./geo.ts');
	const { city } = await import('./cities.ts');
	expect(START_BBOX).toEqual(city('lisbon').bbox);
});

test('regions follow latitude: Porto, Braga and Aveiro are north, Lisbon and Coimbra south', async () => {
	const { regionOf, regionOfBBox } = await import('./geo.ts');
	const { city } = await import('./cities.ts');
	const LISBON_BBOX = city('lisbon').bbox;
	const PORTO_BBOX = city('porto').bbox;
	expect(regionOf([-8.61, 41.15])).toBe('north');
	expect(regionOf([-8.42, 41.55])).toBe('north');
	expect(regionOf([-8.65, 40.64])).toBe('north');
	expect(regionOf([-9.14, 38.72])).toBe('south');
	expect(regionOf([-8.43, 40.2])).toBe('south');
	expect(regionOfBBox(PORTO_BBOX)).toBe('north');
	expect(regionOfBBox(LISBON_BBOX)).toBe('south');
});

test('panning leaves room around every area so each city can be centred on a phone', async () => {
	const { AREAS, PAN_BBOX } = await import('./geo.ts');
	const [w, s, e, n] = PAN_BBOX;
	for (const [aw, as, ae, an] of AREAS) {
		expect(aw - w, 'west').toBeGreaterThanOrEqual(0.5);
		expect(as - s, 'south').toBeGreaterThanOrEqual(0.5);
		expect(e - ae, 'east').toBeGreaterThanOrEqual(0.5);
		expect(n - an, 'north').toBeGreaterThanOrEqual(0.5);
	}
});

test('neighbouring cities join into one area, distant ones stay apart', async () => {
	const { AREAS, SERVICE_BBOX, joinAreas } = await import('./geo.ts');
	const { city } = await import('./cities.ts');
	// Lisbon and Cascais become one area (covering Oeiras between them); Porto and Coimbra are their own.
	expect(AREAS).toHaveLength(3);
	expect(AREAS).toContainEqual([-9.49, 38.67, -9.085, 38.8]);
	expect(AREAS).toContainEqual(city('porto').bbox);
	expect(AREAS).toContainEqual(city('coimbra').bbox);
	expect(SERVICE_BBOX).toEqual([-9.49, 38.67, -8.36, 41.19]);
	// A new city next to Porto (Gaia, say) would join Porto's area; one far away adds an area.
	const gaia = [-8.66, 41.05, -8.52, 41.14] as const;
	const faro = [-7.99, 37.0, -7.88, 37.06] as const;
	expect(joinAreas([...AREAS, gaia])).toHaveLength(3);
	expect(joinAreas([...AREAS, faro])).toHaveLength(4);
});
