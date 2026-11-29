import type { Feature, Point } from 'geojson';
import { CASCAIS_BBOX, LISBON_BBOX, PORTO_BBOX, inBBox, type BBox } from './geo.ts';
import { slugify } from './site.ts';
import type { TreeProps } from './types.ts';

export type City = 'lisbon' | 'cascais' | 'porto';
export type PlaceKind = 'city' | 'parish' | 'street';

/** A place with fruit trees that the search can take the map to. */
export interface Place {
	kind: PlaceKind;
	name: string;
	city: City;
	bbox: BBox;
	count: number;
}

const CITY_BBOX: Record<City, BBox> = { lisbon: LISBON_BBOX, cascais: CASCAIS_BBOX, porto: PORTO_BBOX };
export const CITY_NAME: Record<City, string> = { lisbon: 'Lisboa', cascais: 'Cascais', porto: 'Porto' };
const CITY_NAME_EN: Record<City, string> = { lisbon: 'Lisbon', cascais: 'Cascais', porto: 'Oporto' };

export function cityOf(p: number[]): City | null {
	for (const c of Object.keys(CITY_BBOX) as City[]) if (inBBox(p, CITY_BBOX[c])) return c;
	return null;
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
		const names = (p.kind === 'city' ? [p.name, CITY_NAME_EN[p.city]] : [p.name]).map(fold);
		const score = names.some((n) => n.startsWith(q)) ? 0 : names.some((n) => n.includes(` ${q}`)) ? 1 : -1;
		if (score >= 0) hits.push({ p, score });
	}
	return hits
		.sort((a, b) => a.score - b.score || KIND_ORDER[a.p.kind] - KIND_ORDER[b.p.kind] || b.p.count - a.p.count)
		.slice(0, limit)
		.map((h) => h.p);
}
