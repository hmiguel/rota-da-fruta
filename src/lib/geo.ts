import type { Region } from './types.ts';

/** Lisbon municipality bounding box: minLon, minLat, maxLon, maxLat. */
export const LISBON_BBOX = [-9.235, 38.69, -9.085, 38.8] as const;

/** Cascais municipality bounding box. */
export const CASCAIS_BBOX = [-9.49, 38.67, -9.3, 38.79] as const;

/** Porto municipality bounding box. */
export const PORTO_BBOX = [-8.7, 41.13, -8.54, 41.19] as const;

/** Areas with trees: Lisbon with Cascais, and Porto. */
export const AREAS = [[-9.49, 38.67, -9.085, 38.8], PORTO_BBOX] as const;

/** Box around every area, used to limit panning. */
export const SERVICE_BBOX = [-9.49, 38.67, -8.54, 41.19] as const;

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

/** First view of the map: Lisbon, where most trees are. Users can pan to Cascais. */
export const START_BBOX = LISBON_BBOX;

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
