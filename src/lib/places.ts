import type { Feature, Point } from 'geojson';
import { CITIES, city, type CityId } from './cities.ts';
import { inBBox, type BBox } from './geo.ts';
import { slugify } from './site.ts';
import type { TreeProps } from './types.ts';

export type City = CityId;
export type PlaceKind = 'city' | 'parish' | 'street';

/** A place with fruit trees that the search can take the map to. */
export interface Place {
	kind: PlaceKind;
	name: string;
	city: City;
	bbox: BBox;
	count: number;
}

export const CITY_NAME = Object.fromEntries(CITIES.map((c) => [c.id, c.name.pt])) as Record<City, string>;

/** Every name a city answers to in the search: Portuguese, English and aliases. */
const cityNames = (id: City) => {
	const c = city(id);
	return [...new Set([c.name.pt, c.name.en, ...(c.aliases ?? [])])];
};

export function cityOf(p: number[]): City | null {
	return CITIES.find((c) => inBBox(p, c.bbox))?.id ?? null;
}

/** Every city, parish and street that has at least one tree, with the box around its trees. */
export function buildPlaces(trees: Feature<Point, TreeProps>[]): Place[] {
	const byKey = new Map<string, Place>();
	const add = (kind: PlaceKind, name: string, city: City, [x, y]: number[]) => {
		const key = `${kind}|${city}|${name}`;
		const p = byKey.get(key);
		if (!p) byKey.set(key, { kind, name, city, bbox: [x, y, x, y], count: 1 });
		else {
			const [w, s, e, n] = p.bbox;
			p.bbox = [Math.min(w, x), Math.min(s, y), Math.max(e, x), Math.max(n, y)];
			p.count++;
		}
	};
	for (const t of trees) {
		const c = t.geometry.coordinates;
		const city = cityOf(c);
		if (!city) continue;
		add('city', CITY_NAME[city], city, c);
		if (t.properties.parish) add('parish', t.properties.parish.trim(), city, c);
		if (t.properties.address) add('street', t.properties.address.trim(), city, c);
	}
	return [...byKey.values()];
}

const fold = (s: string) => slugify(s).replace(/-/g, ' ');
const KIND_ORDER: Record<PlaceKind, number> = { city: 0, parish: 1, street: 2 };

/** Places whose name starts with the query (or has a word that does), cities and parishes first. */
export function searchPlaces(places: Place[], query: string, limit = 5): Place[] {
	const q = fold(query);
	if (q.length < 2) return [];
	const hits: { p: Place; score: number }[] = [];
	for (const p of places) {
		const names = (p.kind === 'city' ? cityNames(p.city) : [p.name]).map(fold);
		const score = names.some((n) => n.startsWith(q)) ? 0 : names.some((n) => n.includes(` ${q}`)) ? 1 : -1;
		if (score >= 0) hits.push({ p, score });
	}
	return hits
		.sort((a, b) => a.score - b.score || KIND_ORDER[a.p.kind] - KIND_ORDER[b.p.kind] || b.p.count - a.p.count)
		.slice(0, limit)
		.map((h) => h.p);
}
