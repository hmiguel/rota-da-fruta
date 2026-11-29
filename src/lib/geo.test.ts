import { expect, test } from 'vitest';
import { SERVICE_BBOX, inBBox } from './geo.ts';

test('service area covers Lisbon and Cascais, not Porto', () => {
	expect(inBBox([-9.42, 38.7], SERVICE_BBOX)).toBe(true);
	expect(inBBox([-9.14, 38.72], SERVICE_BBOX)).toBe(true);
	expect(inBBox([-8.61, 41.15], SERVICE_BBOX)).toBe(false);
});

test('the map starts framed on Lisbon, not the whole service area', async () => {
	const { START_BBOX, LISBON_BBOX } = await import('./geo.ts');
	expect(START_BBOX).toEqual(LISBON_BBOX);
});
