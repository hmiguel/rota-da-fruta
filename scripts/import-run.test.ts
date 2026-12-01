import { expect, test } from 'vitest';
import type { TreeFeature } from './import-lib.ts';
import { runImport, type Source } from './import-run.ts';

const tree = (id: string, species = 'fig') =>
	({
		type: 'Feature',
		geometry: { type: 'Point', coordinates: [0, 0] },
		properties: { id, species, address: null, parish: null, source: 'city' }
	}) as TreeFeature;
const src = (id: string, trees: TreeFeature[], min = 1): Source => ({ id, min, load: async () => trees });
const noFetch = (() => {
	throw new Error('no fetch');
}) as unknown as typeof fetch;

test('merges sources and counts per source', async () => {
	const { trees, meta } = await runImport([src('a', [tree('1'), tree('2', 'olive')]), src('b', [tree('3')])], noFetch);
	expect(trees.map((t) => t.properties.id)).toEqual(['1', '2', '3']);
	expect(meta.by_source).toEqual({ a: 2, b: 1 });
	expect(meta.by_species).toEqual({ fig: 2, olive: 1 });
	expect(meta.count).toBe(3);
});

test('rejects when a source is under its minimum', async () => {
	await expect(runImport([src('a', [tree('1')]), src('b', [tree('2')], 5)], noFetch)).rejects.toThrow(/b.*min/);
});

test('rejects when a source fails', async () => {
	const bad: Source = {
		id: 'x',
		min: 0,
		load: async () => {
			throw new Error('down');
		}
	};
	await expect(runImport([src('a', [tree('1')]), bad], noFetch)).rejects.toThrow(/x.*down/);
});

test('every city in the registry has exactly one import source', async () => {
	const { SOURCES } = await import('./import-run.ts');
	const { CITIES } = await import('../src/lib/cities.ts');
	expect(SOURCES.map((s) => s.id).sort()).toEqual(CITIES.map((c) => c.id).sort());
});
