import type { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { VALID, add, asRole, asVisitor, createDb } from './test-db.ts';

const CHECK = '23514';
const NOT_NULL = '23502';
const DENIED = '42501';
const DUPLICATE = '23505';
const LIMIT = 'PT429';

const ON_TREE = ['ripe', 'picked', 'gone', 'wrong_species', 'not_public', 'tree_review'];
const FEEDBACK = ['idea', 'problem', 'other'];

let db: PGlite;
beforeAll(async () => {
	db = await createDb();
}, 30_000);
beforeEach(async () => {
	await db.exec('truncate public.submissions');
});

/** The site's API uses the secret key, which has the service role. */
const asApi = <T>(fn: () => Promise<T>) => asRole(db, 'service_role', fn);

const refused = (work: Promise<unknown>, code: string, message?: string) =>
	expect(work).rejects.toMatchObject(message ? { code, message } : { code });
const rows = async <T = Record<string, unknown>>(sql: string) => (await db.query<T>(sql)).rows;

describe('what each type accepts', () => {
	it('accepts every valid type, in its category, and waits for a decision unless it is only stars', async () => {
		for (const row of Object.values(VALID)) await add(db, row);
		const got = await rows<{ type: string; category: string; status: string }>(
			'select type, category, status from public.submissions'
		);
		expect(Object.fromEntries(got.map((r) => [r.type, r.category]))).toEqual({
			ripe: 'report',
			picked: 'report',
			gone: 'report',
			wrong_species: 'report',
			not_public: 'report',
			missing_tree: 'report',
			tree_review: 'review',
			idea: 'feedback',
			problem: 'feedback',
			other: 'feedback'
		});
		expect(got.filter((r) => r.status !== 'pending')).toEqual([
			{ type: 'tree_review', category: 'review', status: 'approved' }
		]);
	});

	it.each([
		...ON_TREE.map((type) => [type, { tree_id: null }] as const),
		...[...ON_TREE, 'missing_tree'].map((type) => [type, { species: null }] as const),
		['tree_review', { rating: null }] as const,
		...FEEDBACK.map((type) => [type, { note: null }] as const),
		['missing_tree', { lng: null }] as const,
		['missing_tree', { lat: null }] as const,
		['missing_tree', { lng: null, lat: null }] as const
	])('refuses %s with %j', async (type, change) => {
		await refused(add(db, { ...VALID[type], ...change }), CHECK);
	});

	it('refuses a missing language', async () => {
		await refused(add(db, { ...VALID.ripe, lang: null }), NOT_NULL);
	});

	it.each([
		['ripe', { rating: 3 }],
		['gone', { lng: -9.14, lat: 38.72 }],
		['missing_tree', { tree_id: 'porto:1' }],
		['idea', { tree_id: 'porto:1' }],
		['idea', { species: 'fig' }]
	])('refuses fields of other types: %s with %j', async (type, change) => {
		await refused(add(db, { ...VALID[type], ...change }), CHECK);
	});

	it.each([
		['rating 0', 'tree_review', { rating: 0 }],
		['rating 5.5', 'tree_review', { rating: 5.5 }],
		['rating 6', 'tree_review', { rating: 6 }],
		['a rating between halves', 'tree_review', { rating: 3.3 }],
		['a rating that is not a number', 'tree_review', { rating: 'NaN' }],
		['a long note', 'ripe', { note: 'a'.repeat(501) }],
		['an empty tree id', 'ripe', { tree_id: '' }],
		['a long tree id', 'ripe', { tree_id: 'a'.repeat(101) }],
		['an empty species', 'ripe', { species: '' }],
		['a long species', 'ripe', { species: 'a'.repeat(41) }],
		['another language', 'ripe', { lang: 'fr' }],
		['a place in Madrid', 'missing_tree', { lng: -3.7, lat: 40.42 }],
		['a blank note as feedback', 'idea', { note: '  \n\t ' }]
	])('refuses %s', async (_, type, change) => {
		await refused(add(db, { ...VALID[type], ...change }), CHECK);
	});

	it('takes the real fruit of a tree shown as another one, and only then', async () => {
		await asApi(() => add(db, { ...VALID.wrong_species, actual_species: 'olive' }));
		expect(await rows('select species, actual_species from public.submissions')).toEqual([
			{ species: 'fig', actual_species: 'olive' }
		]);
		await refused(add(db, { ...VALID.ripe, actual_species: 'olive' }), CHECK);
		await refused(add(db, { ...VALID.idea, actual_species: 'olive' }), CHECK);
		await refused(add(db, { ...VALID.wrong_species, actual_species: 'fig' }), CHECK);
		await refused(add(db, { ...VALID.wrong_species, actual_species: '' }), CHECK);
		await refused(add(db, { ...VALID.wrong_species, actual_species: 'a'.repeat(41) }), CHECK);
	});

	it('accepts ratings from half a star to five, in halves', async () => {
		const ratings = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
		for (const rating of ratings) await add(db, { ...VALID.tree_review, rating });
		const got = await rows<{ rating: string }>('select rating from public.submissions order by rating');
		expect(got.map((r) => Number(r.rating))).toEqual(ratings);
	});

	it.each([
		['a note of 500 characters', 'ripe', { note: 'ã'.repeat(500) }],
		['a place in the Azores', 'missing_tree', { lng: -25.67, lat: 37.74 }],
		['a place in Madeira', 'missing_tree', { lng: -16.91, lat: 32.65 }]
	])('accepts %s', async (_, type, change) => {
		await add(db, { ...VALID[type], ...change });
		expect(await rows('select id from public.submissions')).toHaveLength(1);
	});
});

describe('status', () => {
	it('never approves feedback', async () => {
		await add(db, VALID.idea);
		await refused(db.query(`update public.submissions set status = 'approved'`), CHECK);
		for (const status of ['archived', 'rejected']) {
			await db.query(`update public.submissions set status = '${status}'`);
			expect(await rows('select status from public.submissions')).toEqual([{ status }]);
		}
	});

	it('records when the status changed, and only then', async () => {
		const changedAt = async () =>
			(await rows<{ at: Date | null }>('select status_changed_at as at from public.submissions'))[0].at;
		await add(db, VALID.ripe);
		await db.query(`update public.submissions set external_ref = 'CARD-1'`);
		expect(await changedAt()).toBeNull();
		await db.query(`update public.submissions set status = 'tracked'`);
		const first = await changedAt();
		expect(first).toBeInstanceOf(Date);
		await db.query(`update public.submissions set external_ref = 'CARD-2'`);
		expect(await changedAt()).toEqual(first);
	});
});

describe('access', () => {
	const STATUSES = ['pending', 'tracked', 'approved', 'rejected', 'archived'];
	const visible = () => asVisitor(db, () => rows<{ note: string }>('select note from public.submissions'));

	it('lets the API send every type', async () => {
		await asApi(async () => {
			for (const row of Object.values(VALID)) await add(db, { ...row, sender: 'a' });
		});
		expect(await rows('select id from public.submissions')).toHaveLength(10);
	});

	it('does not let visitors send anything themselves', async () => {
		for (const row of Object.values(VALID))
			await refused(
				asVisitor(db, () => add(db, row)),
				DENIED
			);
	});

	it.each([
		`update public.submissions set note = 'x'`,
		'delete from public.submissions',
		'truncate public.submissions'
	])('does not let visitors run: %s', async (sql) => {
		await refused(
			asVisitor(db, () => db.query(sql)),
			DENIED
		);
	});

	it('shows visitors only approved items', async () => {
		for (const status of STATUSES) await add(db, { ...VALID.ripe, status, note: status });
		expect(await visible()).toEqual([{ note: 'approved' }]);
		for (const status of ['archived', 'rejected']) {
			await db.query(`update public.submissions set status = '${status}' where note = 'approved'`);
			expect(await visible()).toEqual([]);
		}
	});

	it('never shows feedback to visitors', async () => {
		for (const status of ['pending', 'archived']) await add(db, { ...VALID.idea, status });
		expect(await visible()).toEqual([]);
	});

	it('lets visitors read what the map needs', async () => {
		await add(db, { ...VALID.tree_review, status: 'approved' });
		const sql = `select id, type, category, tree_id, species, lng, lat, rating, note, created_at from public.submissions`;
		expect(await asVisitor(db, () => rows(sql))).toMatchObject([{ type: 'tree_review', tree_id: 'porto:1' }]);
	});

	it.each(['status', 'sender', 'actual_species', 'user_id', 'external_ref', 'lang', 'status_changed_at'])(
		'does not let visitors read %s',
		async (column) => {
			await refused(
				asVisitor(db, () => rows(`select ${column} from public.submissions`)),
				DENIED
			);
		}
	);

	it('gives signed-in people no access yet', async () => {
		await refused(
			asRole(db, 'authenticated', () => rows('select id from public.submissions')),
			DENIED
		);
		await refused(
			asRole(db, 'authenticated', () => add(db, VALID.ripe)),
			DENIED
		);
	});

	it('lets the worker track items, one card each', async () => {
		await add(db, { ...VALID.ripe, note: 'a' });
		await add(db, { ...VALID.ripe, note: 'b' });
		const track = (note: string) =>
			db.query(`update public.submissions set status = 'tracked', external_ref = 'CARD-1' where note = $1`, [note]);
		await asRole(db, 'service_role', async () => {
			expect(await rows('select id from public.submissions')).toHaveLength(2);
			await track('a');
		});
		expect(await rows(`select note from public.submissions where status = 'tracked'`)).toEqual([{ note: 'a' }]);
		await refused(
			asRole(db, 'service_role', () => track('b')),
			DUPLICATE
		);
	});
});

describe('ratings', () => {
	const stars = (rating: number, extra = {}) => add(db, { ...VALID.tree_review, rating, ...extra });
	const average = () =>
		asVisitor(db, () => rows('select tree_id, average::float8, count from public.tree_ratings order by tree_id'));

	it('counts every rating of a tree straight away, with or without a note', async () => {
		await stars(4);
		await stars(4.5, { note: 'Boa' });
		await stars(5, { note: 'Boa', status: 'tracked' });
		await stars(1, { tree_id: 'porto:2' });
		await add(db, VALID.ripe);
		expect(await average()).toEqual([
			{ tree_id: 'porto:1', average: 4.5, count: 3 },
			{ tree_id: 'porto:2', average: 1, count: 1 }
		]);
	});

	it('leaves out rejected and archived ones', async () => {
		await stars(4);
		await stars(1, { status: 'rejected' });
		await stars(1, { status: 'archived' });
		expect(await average()).toEqual([{ tree_id: 'porto:1', average: 4, count: 1 }]);
	});

	it('keeps the note itself private until approved', async () => {
		await stars(4, { note: 'Por aprovar' });
		expect(await asVisitor(db, () => rows('select note from public.submissions'))).toEqual([]);
		await refused(
			asVisitor(db, () => rows('select note from public.tree_ratings')),
			'42703'
		);
	});

	it('treats a blank note as none', async () => {
		await stars(4, { note: ' \n ' });
		expect(await rows('select status, note from public.submissions')).toEqual([{ status: 'approved', note: null }]);
	});

	it('gives nobody else the averages, and nobody can change them', async () => {
		await refused(
			asRole(db, 'authenticated', () => rows('select * from public.tree_ratings')),
			DENIED
		);
		await refused(
			asVisitor(db, () => db.query('delete from public.tree_ratings')),
			'55000'
		);
	});

	it('takes one a day for each tree from one sender', async () => {
		const from = (sender: string, extra = {}) => asApi(() => stars(4, { sender, ...extra }));
		await from('a');
		await refused(from('a', { note: 'Outra vez' }), 'PT409', 'already_rated');
		await from('a', { tree_id: 'porto:2' });
		await from('b');
		await asApi(() => add(db, { ...VALID.ripe, sender: 'a' }));
		expect(await rows('select id from public.submissions')).toHaveLength(4);
	});

	it('takes stars, but no notes, while 200 items wait for a decision', async () => {
		await db.exec(`insert into public.submissions (type, tree_id, species, lang, created_at)
			select 'ripe', 'porto:1', 'fig', 'pt', now() - interval '7 days' from generate_series(1, 200)`);
		await stars(4);
		await refused(stars(4, { note: 'Boa' }), LIMIT, 'backlog_limit');
	});
});

describe('limits', () => {
	const MIDNIGHT = 'public.submissions_day_start(now())';
	const count = async () => (await rows('select id from public.submissions')).length;
	/** Adds many rows in one request; `at` is an SQL expression for when they were sent. */
	const addMany = (n: number, { status = 'pending', at = 'now()' } = {}) =>
		db.exec(`insert into public.submissions (type, tree_id, species, lang, status, created_at)
			select 'ripe', 'porto:1', 'fig', 'pt', '${status}', ${at} from generate_series(1, ${n})`);
	const send = () => asApi(() => add(db, VALID.ripe));

	it('takes 50 a day from everyone together', async () => {
		for (let i = 0; i < 50; i++) await send();
		await refused(send(), LIMIT, 'daily_limit');
		expect(await count()).toBe(50);
	});

	it('counts every row of one big request', async () => {
		const sql = `insert into public.submissions (type, tree_id, species, lang)
			select 'ripe', 'porto:1', 'fig', 'pt' from generate_series(1, 51)`;
		await refused(db.query(sql), LIMIT, 'daily_limit');
		expect(await count()).toBe(0);
	});

	it('takes 10 a day from one sender, and others can still send', async () => {
		const from = (sender: string) => asApi(() => add(db, { ...VALID.ripe, sender }));
		for (let i = 0; i < 10; i++) await from('a');
		await refused(from('a'), LIMIT, 'sender_limit');
		await from('b');
		expect(await count()).toBe(11);
	});

	it('forgets who sent what on earlier days', async () => {
		await add(db, { ...VALID.ripe, sender: 'old', note: 'before', created_at: '2026-01-01T00:00:00Z' });
		await asApi(() => add(db, { ...VALID.ripe, sender: 'new', note: 'today' }));
		expect(await rows('select note, sender from public.submissions order by note')).toEqual([
			{ note: 'before', sender: null },
			{ note: 'today', sender: 'new' }
		]);
	});

	it('counts reviewed items for the day, until they are deleted', async () => {
		await addMany(50, { status: 'rejected' });
		await refused(send(), LIMIT, 'daily_limit');
		await db.exec('delete from public.submissions');
		await send();
		expect(await count()).toBe(1);
	});

	it('starts again at midnight in Lisbon', async () => {
		await addMany(50, { at: `${MIDNIGHT} - interval '1 second'` });
		await send();
		await db.exec('truncate public.submissions');
		await addMany(50, { at: MIDNIGHT });
		await refused(send(), LIMIT, 'daily_limit');
	});

	it.each([
		['2026-07-10T23:30:00Z', '2026-07-10T23:00:00.000Z'],
		['2026-12-10T23:30:00Z', '2026-12-10T00:00:00.000Z']
	])('knows when the Lisbon day of %s started', async (at, start) => {
		const [row] = await rows<{ day: Date }>(`select public.submissions_day_start('${at}') as day`);
		expect(row.day.toISOString()).toBe(start);
	});

	it('takes nothing more with 200 undecided', async () => {
		const at = `now() - interval '7 days'`;
		await addMany(100, { at });
		await addMany(100, { at, status: 'tracked' });
		await refused(send(), LIMIT, 'backlog_limit');
		await db.exec(`update public.submissions set status = 'rejected'
			where id = (select id from public.submissions limit 1)`);
		await send();
		expect(await count()).toBe(201);
	});

	it('keeps its functions out of the public API', async () => {
		const [row] = await rows<{ n: number }>(`select count(*)::int as n from pg_proc
			where proname like 'submissions%' and has_function_privilege('anon', oid, 'execute')`);
		expect(row.n).toBe(0);
	});
});

describe('saved queries in the README', () => {
	const queries = () => {
		const readme = readFileSync(new URL('./README.md', import.meta.url), 'utf8');
		return [...readme.matchAll(/```sql\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
	};

	it('lists undecided items, oldest first', async () => {
		await add(db, { ...VALID.ripe, note: 'new' });
		await add(db, { ...VALID.ripe, note: 'old', status: 'tracked', created_at: '2026-01-01T00:00:00Z' });
		for (const status of ['approved', 'rejected', 'archived']) await add(db, { ...VALID.ripe, status });
		expect((await rows<{ note: string }>(queries()[0])).map((r) => r.note)).toEqual(['old', 'new']);
	});

	it('deletes only items rejected over 30 days ago', async () => {
		const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
		await add(db, { ...VALID.ripe, note: 'old spam', status: 'rejected', status_changed_at: ago(31) });
		await add(db, { ...VALID.ripe, note: 'new spam', status: 'rejected', status_changed_at: ago(29) });
		await add(db, { ...VALID.ripe, note: 'live', status: 'approved', status_changed_at: ago(31) });
		await db.exec(queries()[1]);
		expect(await rows('select note from public.submissions order by note')).toEqual([
			{ note: 'live' },
			{ note: 'new spam' }
		]);
	});
});

describe('claiming items for the review board', () => {
	const claim = (n = 10) =>
		asApi(async () =>
			(await db.query<{ note: string }>(`select * from public.claim_for_board(${n})`)).rows.map((r) => r.note)
		);
	const waiting = (note: string, minutes: number) =>
		add(db, { ...VALID.idea, note, created_at: new Date(Date.now() - minutes * 60_000).toISOString() });

	it('gives the oldest first, and each to one run only', async () => {
		for (const [note, age] of [
			['new', 1],
			['oldest', 3],
			['old', 2]
		] as const)
			await waiting(note, age);
		expect((await claim(2)).sort()).toEqual(['old', 'oldest']);
		expect(await claim(2)).toEqual(['new']);
		expect(await claim(2)).toEqual([]);
	});

	it('gives an item again after 5 minutes, if it still has no card', async () => {
		await waiting('a', 1);
		await claim();
		const [{ left }] = await rows<{ left: number }>(
			'select extract(epoch from claimed_until - now())::int as left from public.submissions'
		);
		expect(left).toBeGreaterThan(290);
		expect(left).toBeLessThanOrEqual(300);
		await db.exec("update public.submissions set claimed_until = now() - interval '1 second'");
		expect(await claim()).toEqual(['a']);
		await db.exec("update public.submissions set claimed_until = null, status = 'tracked', external_ref = 'FRUTA-1'");
		expect(await claim()).toEqual([]);
	});

	it('leaves out what is already decided, such as stars without a note', async () => {
		await add(db, VALID.tree_review);
		expect(await claim()).toEqual([]);
	});

	it('is out of reach for visitors', async () => {
		await asVisitor(db, async () => {
			await refused(db.query('select * from public.claim_for_board(1)'), DENIED);
			await refused(db.query('select claimed_until from public.submissions'), DENIED);
		});
	});
});
