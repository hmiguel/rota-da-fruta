import type { BBox } from './geo.ts';

/**
 * Every city with trees on the map. Adding a city is one entry here plus its importer in
 * `scripts/sources/` (registered in `scripts/import-run.ts` under the same id), and its council
 * and licence in `about.credit` and `about.source` (tests check all three).
 */
export interface CityInfo {
	/** Stable id: tree ids are prefixed with it and `meta.json` counts by it. */
	id: string;
	name: { pt: string; en: string };
	/** Other names the place search should find it by. */
	aliases?: readonly string[];
	/** Municipality bounding box: minLon, minLat, maxLon, maxLat. Trees outside it are dropped on import. */
	bbox: BBox;
	/** Who publishes the tree data, as credited in the app. */
	council: string;
	/** Licence of the tree data, or null when the council publishes it without one. */
	licence: string | null;
}

export const CITIES = [
	{
		id: 'lisbon',
		name: { pt: 'Lisboa', en: 'Lisbon' },
		bbox: [-9.235, 38.69, -9.085, 38.8],
		council: 'Câmara Municipal de Lisboa',
		licence: 'CC0'
	},
	{
		id: 'cascais',
		name: { pt: 'Cascais', en: 'Cascais' },
		bbox: [-9.49, 38.67, -9.3, 38.79],
		council: 'Câmara Municipal de Cascais',
		licence: 'CC BY 4.0'
	},
	{
		id: 'porto',
		name: { pt: 'Porto', en: 'Porto' },
		aliases: ['Oporto'],
		bbox: [-8.7, 41.13, -8.54, 41.19],
		council: 'Câmara Municipal do Porto',
		licence: null
	},
	{
		id: 'coimbra',
		name: { pt: 'Coimbra', en: 'Coimbra' },
		bbox: [-8.58, 40.13, -8.36, 40.32],
		council: 'Câmara Municipal de Coimbra',
		licence: null
	}
] as const satisfies readonly CityInfo[];

export type CityId = (typeof CITIES)[number]['id'];

/** Where the map opens: Lisbon, where most trees are. */
export const START_CITY: CityId = 'lisbon';

export function city(id: CityId): CityInfo {
	return CITIES.find((c) => c.id === id)!;
}
