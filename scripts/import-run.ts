import { SPECIES } from '../src/lib/species.ts';
import { fetchAllCity, summarize, toTreeFeature, type TreeFeature } from './import-lib.ts';
import { fetchAllCascais, toCascaisFeature } from './sources/cascais.ts';
import { fetchAllCoimbra, toCoimbraFeature } from './sources/coimbra.ts';
import { fetchAllPorto, toPortoFeature } from './sources/porto.ts';

export interface Source {
	/** The city this source fills: an id from `src/lib/cities.ts` (a test checks they match). */
	id: string;
	/** Fewer trees than this means the upstream data is broken; abort instead of overwriting. */
	min: number;
	load(fetchFn: typeof fetch): Promise<TreeFeature[]>;
}

const keep = (t: TreeFeature | null): t is TreeFeature => t !== null;

export const SOURCES: Source[] = [
	{
		id: 'lisbon',
		min: 500,
		load: async (f) => (await fetchAllCity(f)).map((x) => toTreeFeature(x, SPECIES)).filter(keep)
	},
	{
		id: 'cascais',
		min: 1000,
		load: async (f) => (await fetchAllCascais(f)).map((x) => toCascaisFeature(x, SPECIES)).filter(keep)
	},
	{
		id: 'porto',
		min: 1000,
		load: async (f) => (await fetchAllPorto(f)).map((x) => toPortoFeature(x, SPECIES)).filter(keep)
	},
	{
		id: 'coimbra',
		min: 1000,
		load: async (f) => (await fetchAllCoimbra(f)).map((x) => toCoimbraFeature(x, SPECIES)).filter(keep)
	}
];

export async function runImport(sources: Source[], fetchFn: typeof fetch) {
	const trees: TreeFeature[] = [];
	const bySource: Record<string, number> = {};
	for (const s of sources) {
		let got: TreeFeature[];
		try {
			got = await s.load(fetchFn);
		} catch (e) {
			throw new Error(`Source ${s.id} failed: ${(e as Error).message}`);
		}
		if (got.length < s.min) throw new Error(`Source ${s.id} has ${got.length} trees, below min ${s.min}`);
		bySource[s.id] = got.length;
		trees.push(...got);
	}
	return { trees, meta: summarize(trees, bySource) };
}
