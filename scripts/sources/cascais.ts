import { city } from '../../src/lib/cities.ts';
import { inBBox } from '../../src/lib/geo.ts';

const CASCAIS_BBOX = city('cascais').bbox;
import { matchSpecies } from '../../src/lib/species.ts';
import type { Species } from '../../src/lib/types.ts';
import { text, type TreeFeature } from '../import-lib.ts';

/** Cascais open data (CC BY 4.0): trees in public space. The resource files are timestamped, so resolve them from the package. */
export const CASCAIS_PACKAGE = 'https://dadosabertos.cascais.pt/api/3/action/package_show?id=geocascais-arvore';

export interface CascaisFeature {
	type: 'Feature';
	geometry: { type: 'Point'; coordinates: [number, number] } | null;
	properties: Record<string, unknown>;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function toCascaisFeature(f: CascaisFeature, list: Species[]): TreeFeature | null {
	const c = f.geometry?.coordinates;
	if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1]) || !inBBox(c, CASCAIS_BBOX)) return null;
	const sp = matchSpecies(text(f.properties.nome_cientifico), list);
	if (!sp || sp.tier === 'excluded') return null;
	const n = f.properties.numero_registo;
	if (n === null || n === undefined || n === '') return null;
	return {
		type: 'Feature',
		geometry: { type: 'Point', coordinates: [round6(c[0]), round6(c[1])] },
		properties: {
			id: `cascais:${n}`,
			species: sp.id,
			address: text(f.properties.rua),
			parish: text(f.properties.freguesia),
			source: 'city'
		}
	};
}

async function getJson(fetchFn: typeof fetch, url: string) {
	const res = await fetchFn(url);
	if (!res.ok) throw new Error(`Cascais: HTTP ${res.status} for ${url}`);
	return res.json();
}

export async function fetchAllCascais(fetchFn: typeof fetch): Promise<CascaisFeature[]> {
	const pkg = await getJson(fetchFn, CASCAIS_PACKAGE);
	const resources: { format?: string; url?: string }[] = pkg.result?.resources ?? [];
	const geo = resources.find((r) => r.format?.toLowerCase() === 'geojson' || r.url?.endsWith('.geojson'));
	if (!geo?.url) throw new Error('Cascais: no GeoJSON resource in package');
	const body = await getJson(fetchFn, geo.url);
	return body.features ?? [];
}
