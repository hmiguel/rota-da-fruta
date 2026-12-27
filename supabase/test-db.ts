import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';

const MIGRATIONS = new URL('./migrations/', import.meta.url);

/** An in-process Postgres with Supabase's roles and default grants, and every migration applied. */
export async function createDb(): Promise<PGlite> {
	const db = await PGlite.create();
	await db.exec(`
		create role anon nologin;
		create role authenticated nologin;
		create role service_role nologin bypassrls;
		alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
		alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
	`);
	for (const file of readdirSync(MIGRATIONS).sort()) await db.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
	return db;
}

export async function asRole<T>(db: PGlite, role: 'anon' | 'authenticated' | 'service_role', fn: () => Promise<T>) {
	await db.exec(`set role ${role}`);
	try {
		return await fn();
	} finally {
		await db.exec('reset role');
	}
}

/** Runs `fn` with the rights of someone using the site. */
export const asVisitor = <T>(db: PGlite, fn: () => Promise<T>): Promise<T> => asRole(db, 'anon', fn);

/** Inserts exactly these columns, and reads nothing back (visitors can't read what they send). */
export async function add(db: PGlite, row: Record<string, unknown>): Promise<void> {
	const cols = Object.keys(row);
	await db.query(
		`insert into public.submissions (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
		Object.values(row)
	);
}

const onTree = { tree_id: 'porto:1', species: 'fig', lang: 'pt' };
const feedback = { note: 'Olá', lang: 'pt' };

/** One valid row per type. */
export const VALID: Record<string, Record<string, unknown>> = {
	ripe: { type: 'ripe', ...onTree },
	picked: { type: 'picked', ...onTree },
	gone: { type: 'gone', ...onTree },
	wrong_species: { type: 'wrong_species', ...onTree },
	not_public: { type: 'not_public', ...onTree },
	missing_tree: { type: 'missing_tree', species: 'fig', lang: 'pt', lng: -9.14, lat: 38.72 },
	tree_review: { type: 'tree_review', ...onTree, rating: 4 },
	idea: { type: 'idea', ...feedback },
	problem: { type: 'problem', ...feedback },
	other: { type: 'other', ...feedback }
};
