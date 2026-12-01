import { CITIES, START_CITY, city } from './cities.ts';
import type { Region } from './types.ts';

/** Cities closer than this (about 10 km) count as one area, so the towns between them are covered. */
const JOIN_GAP = 0.1;

const near = (a: BBox, b: BBox) =>
	a[0] <= b[2] + JOIN_GAP && b[0] <= a[2] + JOIN_GAP && a[1] <= b[3] + JOIN_GAP && b[1] <= a[3] + JOIN_GAP;
const union = (a: BBox, b: BBox): BBox => [
	Math.min(a[0], b[0]),
	Math.min(a[1], b[1]),
	Math.max(a[2], b[2]),
	Math.max(a[3], b[3])
];

/** Joins boxes that touch or nearly touch until none do. */
export function joinAreas(boxes: readonly BBox[]): BBox[] {
	let out = [...boxes];
	for (let merged = true; merged;) {
		merged = false;
		for (let i = 0; i < out.length && !merged; i++)
			for (let j = i + 1; j < out.length && !merged; j++)
				if (near(out[i], out[j])) {
					out = [...out.filter((_, k) => k !== i && k !== j), union(out[i], out[j])];
					merged = true;
				}
	}
	return out;
}

/** Areas with trees: each city, with neighbouring cities (Lisbon and Cascais) joined into one. */
export const AREAS: readonly BBox[] = joinAreas(CITIES.map((c) => c.bbox));

/** Box around every area, used to limit panning. */
export const SERVICE_BBOX: BBox = AREAS.reduce(union);

/**
 * How far the map can pan: the service area plus about 60 km on every side. With less, a city at
 * the edge (Porto, top right) can't be centred, and the map pushes back while dragging.
 */
const PAN_MARGIN = 0.6;
export const PAN_BBOX = [
	SERVICE_BBOX[0] - PAN_MARGIN,
	SERVICE_BBOX[1] - PAN_MARGIN,
	SERVICE_BBOX[2] + PAN_MARGIN,
	SERVICE_BBOX[3] + PAN_MARGIN
] as const;

/** First view of the map. */
export const START_BBOX: BBox = city(START_CITY).bbox;

export type BBox = readonly [number, number, number, number];

/** North of this latitude (about Aveiro) fruit ripens on the northern calendar: Porto, Braga, Aveiro. */
export const NORTH_FROM_LAT = 40.5;

export function inBBox([lon, lat]: number[], [w, s, e, n]: BBox): boolean {
	return lon >= w && lon <= e && lat >= s && lat <= n;
}

/** True when the point is inside one of the areas with trees (not just the box around them). */
export function inServiceArea(p: number[]): boolean {
	return AREAS.some((a) => inBBox(p, a));
}

export function regionOf([, lat]: number[]): Region {
	return lat >= NORTH_FROM_LAT ? 'north' : 'south';
}

/** Region of the middle of what the map shows. */
export function regionOfBBox([w, s, e, n]: BBox): Region {
	return regionOf([(w + e) / 2, (s + n) / 2]);
}
