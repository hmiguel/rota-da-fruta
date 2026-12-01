import { expect, test } from 'vitest';
import { CITIES, START_CITY, city } from './cities.ts';

test('each city has a unique id and a valid municipality box', () => {
	expect(new Set(CITIES.map((c) => c.id)).size).toBe(CITIES.length);
	for (const c of CITIES) {
		const [w, s, e, n] = c.bbox;
		expect(w < e && s < n, c.id).toBe(true);
		// Mainland Portugal and the islands.
		expect(w >= -32 && e <= -6 && s >= 30 && n <= 42.2, c.id).toBe(true);
		expect(c.name.pt && c.name.en && c.council, c.id).toBeTruthy();
	}
});

test('the map starts on a city in the registry', () => {
	expect(city(START_CITY).id).toBe(START_CITY);
});
