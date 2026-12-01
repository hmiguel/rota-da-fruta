import { city } from '../../src/lib/cities.ts';
import { inBBox } from '../../src/lib/geo.ts';

const PORTO_BBOX = city('porto').bbox;
import { matchSpecies } from '../../src/lib/species.ts';
import type { Species } from '../../src/lib/types.ts';
import { text, type TreeFeature } from '../import-lib.ts';

/** Porto City Council tree inventory, the layer behind its public "Árvores do Porto" ArcGIS dashboard. */
export const PORTO_LAYER =
	'https://services6.arcgis.com/1fFyrPgHFbxi0TNm/arcgis/rest/services/ArvoresPorto/FeatureServer/1';
const PAGE = 5000;

export interface PortoFeature {
	type: 'Feature';
	geometry: { type: 'Point'; coordinates: [number, number] } | null;
	properties: Record<string, unknown>;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function toPortoFeature(f: PortoFeature, list: Species[]): TreeFeature | null {
	const c = f.geometry?.coordinates;
	if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || !inBBox(c, PORTO_BBOX)) return null;
	const sp = matchSpecies(text(f.properties.esp_nomecientifico), list);
	if (!sp || sp.tier === 'excluded') return null;
	const n = f.properties.objectid;
	if (n === null || n === undefined || n === '') return null;
	return {
		type: 'Feature',
		geometry: { type: 'Point', coordinates: [round6(c[0]), round6(c[1])] },
		properties: {
			id: `porto:${n}`,
			species: sp.id,
			address: text(f.properties.cald_arruamento),
			parish: null,
			source: 'city'
		}
	};
}

export function pageUrl(offset: number): string {
	const q = new URLSearchParams({
		where: '1=1',
		outFields: 'objectid,esp_nomecientifico,cald_arruamento',
		orderByFields: 'objectid',
		resultOffset: String(offset),
		resultRecordCount: String(PAGE),
		outSR: '4326',
		f: 'geojson'
	});
	return `${PORTO_LAYER}/query?${q}`;
}

export async function fetchAllPorto(fetchFn: typeof fetch): Promise<PortoFeature[]> {
	const all: PortoFeature[] = [];
	for (let offset = 0; ; offset += PAGE) {
		const url = pageUrl(offset);
		const res = await fetchFn(url);
		if (!res.ok) throw new Error(`Porto: HTTP ${res.status} for ${url}`);
		const body = await res.json();
		if (body.error) throw new Error(`Porto: ${body.error.message ?? 'query failed'}`);
		const page: PortoFeature[] = body.features ?? [];
		all.push(...page);
		if (!body.properties?.exceededTransferLimit && page.length < PAGE) return all;
		if (page.length === 0) return all;
	}
}
