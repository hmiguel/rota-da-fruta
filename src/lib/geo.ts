/** Lisbon municipality bounding box: minLon, minLat, maxLon, maxLat. */
export const LISBON_BBOX = [-9.235, 38.69, -9.085, 38.8] as const;

/** Cascais municipality bounding box. */
export const CASCAIS_BBOX = [-9.49, 38.67, -9.3, 38.79] as const;

/** Area the map covers: Lisbon and Cascais. */
export const SERVICE_BBOX = [-9.49, 38.67, -9.085, 38.8] as const;

/** First view of the map: Lisbon, where most trees are. Users can pan to Cascais. */
export const START_BBOX = LISBON_BBOX;

export type BBox = readonly [number, number, number, number];

export function inBBox([lon, lat]: number[], [w, s, e, n]: BBox): boolean {
	return lon >= w && lon <= e && lat >= s && lat <= n;
}
