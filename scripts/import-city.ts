import { writeFileSync } from 'node:fs';
import { packTrees } from '../src/lib/trees-format.ts';
import { SOURCES, runImport } from './import-run.ts';

try {
	const { trees, meta } = await runImport(SOURCES, fetch);
	writeFileSync('static/trees.json', JSON.stringify(packTrees({ type: 'FeatureCollection', features: trees })));
	writeFileSync('static/meta.json', JSON.stringify(meta, null, 1));
	console.log(meta.by_source, meta.by_species);
} catch (e) {
	console.error(`${(e as Error).message}; not overwriting existing data.`);
	process.exit(1);
}
