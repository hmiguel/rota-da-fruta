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
