import { city } from '../../src/lib/cities.ts';
import { inBBox } from '../../src/lib/geo.ts';
import { matchSpecies } from '../../src/lib/species.ts';
import type { Species } from '../../src/lib/types.ts';
import { text, type TreeFeature } from '../import-lib.ts';

const COIMBRA_BBOX = city('coimbra').bbox;

/** Coimbra City Council tree inventory, the layer behind its public "Inventário Arbóreo" ArcGIS dashboard. */
export const COIMBRA_LAYER =
	'https://utility.arcgis.com/usrsvcs/servers/a5a6ba00b4d14d9d85aa101bb5f86688/rest/services/PATRIMONIO_ARBOREO/InventariadoParqueArboreo/FeatureServer/24';
const PAGE = 2000;

export interface CoimbraFeature {
	type: 'Feature';
	geometry: { type: 'Point'; coordinates: [number, number] } | null;
	properties: Record<string, unknown>;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
/** The inventory spells olive "Olea europea". */
const fixName = (s: string | null) => s?.replace(/\beuropea\b/i, 'europaea') ?? null;

export function toCoimbraFeature(f: CoimbraFeature, list: Species[]): TreeFeature | null {
	const c = f.geometry?.coordinates;
	if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || !inBBox(c, COIMBRA_BBOX)) return null;
	const sp = matchSpecies(fixName(text(f.properties.NomeCientifico)), list);
	if (!sp || sp.tier === 'excluded') return null;
	const n = f.properties.OBJECTID;
	if (n === null || n === undefined || n === '') return null;
	return {
		type: 'Feature',
		geometry: { type: 'Point', coordinates: [round6(c[0]), round6(c[1])] },
		properties: {
			id: `coimbra:${n}`,
			species: sp.id,
			address: text(f.properties.Arruamento),
			parish: text(f.properties.Freguesia),
			source: 'city'
		}
	};
}

export function pageUrl(offset: number): string {
	const q = new URLSearchParams({
		where: '1=1',
		outFields: 'OBJECTID,NomeCientifico,Arruamento,Freguesia',
		orderByFields: 'OBJECTID',
		resultOffset: String(offset),
		resultRecordCount: String(PAGE),
		outSR: '4326',
		f: 'geojson'
	});
	return `${COIMBRA_LAYER}/query?${q}`;
}

export async function fetchAllCoimbra(fetchFn: typeof fetch): Promise<CoimbraFeature[]> {
	const all: CoimbraFeature[] = [];
	for (let offset = 0; ; offset += PAGE) {
		const url = pageUrl(offset);
		const res = await fetchFn(url);
		if (!res.ok) throw new Error(`Coimbra: HTTP ${res.status} for ${url}`);
		const body = await res.json();
		if (body.error) throw new Error(`Coimbra: ${body.error.message ?? 'query failed'}`);
		const page: CoimbraFeature[] = body.features ?? [];
		all.push(...page);
		if (page.length === 0 || (!body.properties?.exceededTransferLimit && page.length < PAGE)) return all;
	}
}
