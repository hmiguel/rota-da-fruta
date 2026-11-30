import { expect, test } from 'vitest';
import { SERVICE_BBOX, inBBox, inServiceArea } from './geo.ts';

test('service area covers Lisbon, Cascais and Porto, not the land between', () => {
	for (const p of [[-9.42, 38.7], [-9.14, 38.72], [-8.61, 41.15]]) {
		expect(inServiceArea(p), String(p)).toBe(true);
		expect(inBBox(p, SERVICE_BBOX), String(p)).toBe(true);
	}
	expect(inServiceArea([-8.43, 40.2])).toBe(false); // Coimbra
	expect(inServiceArea([-7.9, 37.0])).toBe(false); // Faro
});

test('the map starts framed on Lisbon, not the whole service area', async () => {
	const { START_BBOX, LISBON_BBOX } = await import('./geo.ts');
	expect(START_BBOX).toEqual(LISBON_BBOX);
});

test('regions follow latitude: Porto, Braga and Aveiro are north, Lisbon and Coimbra south', async () => {
	const { regionOf, regionOfBBox, LISBON_BBOX, PORTO_BBOX } = await import('./geo.ts');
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
