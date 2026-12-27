import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { ERRORS, ITEM_FIELDS, ITEM_TYPES, handle, type Env } from './handler.ts';

const env: Env = {
	SUPABASE_URL: 'https://db.test/',
	SUPABASE_PUBLISHABLE_KEY: 'public',
	SUPABASE_SECRET_KEY: 'secret',
	TURNSTILE_SECRET_KEY: 'bot-secret'
};
const NOW = new Date('2026-11-15T12:00:00Z');
const IP = '203.0.113.7';
const ripe = { type: 'ripe', tree_id: 'porto:1', species: 'fig', lang: 'pt' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

interface Call {
	url: URL;
	key: string | null;
	body: Record<string, unknown> | null;
	headers: Headers;
}

/** The outside world: Turnstile and Supabase. */
function world({
	bot = () => json({ success: true }),
	db = (url: URL, method: string): Response => (method === 'POST' ? new Response(null, { status: 201 }) : json([]))
}: { bot?: () => Response | Promise<Response>; db?: (url: URL, method: string) => Response } = {}) {
	const toBot: Call[] = [];
	const toDb: Call[] = [];
	const fetchFn = (async (input: string, init: RequestInit = {}) => {
		const url = new URL(input);
		const headers = new Headers(init.headers);
		const call = { url, key: headers.get('apikey'), headers, body: init.body ? JSON.parse(init.body as string) : null };
		if (url.hostname === 'challenges.cloudflare.com') {
			toBot.push(call);
			return bot();
		}
		expect(url.origin).toBe('https://db.test');
		toDb.push(call);
		return db(url, init.method ?? 'GET');
	}) as typeof fetch;
	return { toBot, toDb, fetchFn };
}

function post(body: unknown, { origin = 'https://site.test' as string | null, ip = IP } = {}) {
	const headers = new Headers({ 'Content-Type': 'application/json', 'CF-Connecting-IP': ip });
	if (origin) headers.set('Origin', origin);
	return new Request('https://site.test/api/submissions', {
		method: 'POST',
		headers,
		body: typeof body === 'string' ? body : JSON.stringify(body)
	});
}
const get = (path: string) => new Request(`https://site.test${path}`);

async function send(request: Request, w = world(), now = NOW) {
	const res = await handle(request, env, { fetchFn: w.fetchFn, now });
	return { status: res.status, error: res.status === 201 ? null : (await res.json()).error, ...w };
}

describe('sending', () => {
	it('checks the token, then saves the item with the secret key', async () => {
		const r = await send(post({ ...ripe, note: 'Olá', token: 't' }));
		expect(r.status).toBe(201);
		expect(r.toBot[0].body).toEqual({ secret: 'bot-secret', response: 't' });
		expect(r.toDb).toHaveLength(1);
		expect(r.toDb[0].url.href).toBe('https://db.test/rest/v1/submissions');
		expect(r.toDb[0].key).toBe('secret');
		expect(r.toDb[0].headers.get('prefer')).toBe('return=minimal');
		expect(r.toDb[0].body).toEqual({ ...ripe, note: 'Olá', sender: expect.any(String) });
	});

	it('passes on known fields only', async () => {
		const extra = { status: 'approved', id: 'x', user_id: 'x', external_ref: 'x', created_at: 'x', sender: 'me' };
		const r = await send(post({ ...ripe, ...extra, token: 't' }));
		expect(r.toDb[0].body).toEqual({ ...ripe, sender: expect.any(String) });
		expect(r.toDb[0].body!.sender).not.toBe('me');
	});

	it.each([
		['a missing token', ripe, undefined],
		['a huge token', { ...ripe, token: 'a'.repeat(2049) }, undefined],
		['a refused token', { ...ripe, token: 't' }, { success: false, 'error-codes': ['invalid-input-response'] }],
		['a token used before', { ...ripe, token: 't' }, { success: false, 'error-codes': ['timeout-or-duplicate'] }]
	])('saves nothing with %s', async (_, body, verdict) => {
		const r = await send(post(body), world({ bot: () => json(verdict ?? { success: true }) }));
		expect([r.status, r.error]).toEqual([403, 'bot_check']);
		expect(r.toDb).toEqual([]);
	});

	it.each([
		['fails', () => json({}, 500)],
		['is not reachable', () => Promise.reject(new TypeError('fetch failed'))],
		['refuses our own key', () => json({ success: false, 'error-codes': ['invalid-input-secret'] })]
	])('saves nothing and does not blame the person when the bot check %s', async (_, bot) => {
		const r = await send(post({ ...ripe, token: 't' }), world({ bot }));
		expect([r.status, r.error]).toEqual([502, 'unavailable']);
		expect(r.toDb).toEqual([]);
	});

	it.each([
		['not JSON', 'hello'],
		['a list', [{ ...ripe, token: 't' }]],
		['null', null],
		['an unknown type', { ...ripe, type: 'spam', token: 't' }],
		['a type with no form yet', { ...ripe, type: 'missing_tree', token: 't' }],
		['a note that is not text', { ...ripe, note: { a: 1 }, token: 't' }],
		['a rating that is not a number', { ...ripe, type: 'tree_review', rating: '4', token: 't' }]
	])('refuses %s without using the token', async (_, body) => {
		const r = await send(post(body));
		expect([r.status, r.error]).toEqual([400, 'bad_item']);
		expect(r.toBot).toEqual([]);
	});

	it('refuses big bodies and other sites', async () => {
		expect(await send(post({ ...ripe, note: 'a'.repeat(9000), token: 't' }))).toMatchObject({
			status: 413,
			error: 'too_large'
		});
		for (const origin of ['https://evil.test', 'null', null]) {
			const r = await send(post({ ...ripe, token: 't' }, { origin }));
			expect([r.status, r.error]).toEqual([403, 'other_site']);
			expect(r.toBot).toEqual([]);
		}
	});

	it('accepts the longest note with the longest token', async () => {
		const r = await send(post({ ...ripe, note: '€'.repeat(500), token: 'a'.repeat(2048) }));
		expect(r.status).toBe(201);
	});

	it.each([
		[json({ code: 'PT429', message: 'sender_limit' }, 429), 429, 'sender_limit'],
		[json({ code: 'PT429', message: 'daily_limit' }, 429), 429, 'daily_limit'],
		[json({ code: 'PT429', message: 'backlog_limit' }, 429), 429, 'backlog_limit'],
		[json({ code: 'PT409', message: 'already_rated' }, 409), 409, 'already_rated'],
		[json({ code: '23505', message: 'duplicate key' }, 409), 400, 'bad_item'],
		[json({ message: 'slow down' }, 429), 502, 'unavailable'],
		[json({ code: '23514', message: 'violates check rating_when_needed' }, 400), 400, 'bad_item'],
		[json({ code: '42501' }, 401), 502, 'unavailable'],
		[new Response('<html>', { status: 500 }), 502, 'unavailable']
	])('database answer %# becomes %s %s', async (answer, status, error) => {
		const r = await send(post({ ...ripe, token: 't' }), world({ db: () => answer }));
		expect([r.status, r.error]).toEqual([status, error]);
	});
});

describe('who sent it', () => {
	const sender = async (ip: string, now = NOW) =>
		(await send(post({ ...ripe, token: 't' }, { ip }), world(), now)).toDb[0].body!.sender as string;

	it('is a code: the same all day, different for others and the next day', async () => {
		const mine = await sender(IP);
		expect(mine).toMatch(/^[0-9a-f]{64}$/);
		expect(await sender(IP, new Date('2026-11-15T23:30:00Z'))).toBe(mine);
		expect(await sender('203.0.113.8')).not.toBe(mine);
		expect(await sender(IP, new Date('2026-11-16T00:30:00Z'))).not.toBe(mine);
	});

	it("depends on the secret, so it can't be worked out from a list of addresses", async () => {
		const w = world();
		await handle(
			post({ ...ripe, token: 't' }),
			{ ...env, SUPABASE_SECRET_KEY: 'other' },
			{ fetchFn: w.fetchFn, now: NOW }
		);
		expect(w.toDb[0].body!.sender).toMatch(/^[0-9a-f]{64}$/);
		expect(w.toDb[0].body!.sender).not.toBe(await sender(IP));
	});

	it('changes at midnight in Lisbon, like the daily limit', async () => {
		const before = await sender(IP, new Date('2026-07-10T22:59:00Z'));
		expect(await sender(IP, new Date('2026-07-10T23:01:00Z'))).not.toBe(before);
	});

	it('is one code for a whole IPv6 home network', async () => {
		const mine = await sender('2001:db8:1:2::1');
		expect(await sender('2001:0db8:0001:0002:ffff:1:2:3')).toBe(mine);
		expect(await sender('2001:db8:1:3::1')).not.toBe(mine);
	});

	it('never sends the address anywhere', async () => {
		const r = await send(post({ ...ripe, token: 't' }));
		for (const c of [...r.toDb, ...r.toBot])
			expect(JSON.stringify([c.url.href, c.body, [...c.headers]])).not.toContain(IP);
	});
});

describe('reading', () => {
	const read = async (path: string, db: (url: URL) => Response) => {
		const w = world({ db });
		const res = await handle(get(path), env, { fetchFn: w.fetchFn, now: NOW });
		return { res, body: await res.json(), ...w };
	};

	it('gives the newest condition of each tree and the trees that carry a warning', async () => {
		const at = (d: number) => `2026-11-${d}T09:00:00+00:00`;
		const r = await read('/api/reports', (url) =>
			url.search.includes('gone')
				? json([
						{ tree_id: 'c', type: 'gone', created_at: at(12) },
						{ tree_id: 'd', type: 'not_public', created_at: at(11) },
						{ tree_id: 'c', type: 'wrong_species', created_at: at(10) }
					])
				: json([
						{ tree_id: 'a', type: 'picked', created_at: at(10) },
						{ tree_id: 'a', type: 'ripe', created_at: at(12) },
						{ tree_id: 'b', type: 'picked', created_at: at(11) }
					])
		);
		expect(r.body).toEqual({
			latest: [
				{ tree_id: 'a', kind: 'ripe', at: at(12) },
				{ tree_id: 'b', kind: 'picked', at: at(11) }
			],
			warnings: [
				{ tree_id: 'c', kind: 'gone', at: at(12) },
				{ tree_id: 'd', kind: 'not_public', at: at(11) }
			]
		});
		const asked = r.toDb.map((c) => Object.fromEntries(c.url.searchParams));
		expect(asked[0]).toMatchObject({
			type: 'in.(ripe,picked)',
			created_at: 'gte.2026-11-01T12:00:00.000Z',
			order: 'created_at.desc',
			limit: '1000'
		});
		expect(asked[1]).toMatchObject({ type: 'in.(gone,wrong_species,not_public)', limit: '1000' });
	});

	it('gives the average of one tree and its 20 newest visits, leaving out stars without a comment', async () => {
		const row = { id: '1', type: 'tree_review', rating: 4.5, note: 'Boa', created_at: '2026-11-10T09:00:00+00:00' };
		const r = await read('/api/reviews?tree_id=a%26b%3Dc', (url) =>
			json(url.pathname.endsWith('tree_ratings') ? [{ average: 4.2, count: 5 }] : [row])
		);
		expect(r.body).toEqual({
			rating: { average: 4.2, count: 5 },
			entries: [{ id: '1', type: 'tree_review', rating: 4.5, note: 'Boa', at: row.created_at }]
		});
		const average = r.toDb.find((c) => c.url.pathname === '/rest/v1/tree_ratings')!;
		expect(Object.fromEntries(average.url.searchParams)).toEqual({ select: 'average,count', tree_id: 'eq.a&b=c' });
		const written = r.toDb.find((c) => c.url.pathname === '/rest/v1/submissions')!;
		expect(Object.fromEntries(written.url.searchParams)).toMatchObject({
			tree_id: 'eq.a&b=c',
			or: '(type.neq.tree_review,note.not.is.null)',
			order: 'created_at.desc',
			limit: '20'
		});
	});

	it('gives no average for a tree nobody rated', async () => {
		expect((await read('/api/reviews?tree_id=a', () => json([]))).body).toEqual({ rating: null, entries: [] });
	});

	it('reads with the public key, so the database only gives approved items', async () => {
		for (const path of ['/api/reports', '/api/reviews?tree_id=a']) {
			const r = await read(path, () => json([]));
			expect(new Set(r.toDb.map((c) => c.key))).toEqual(new Set(['public']));
		}
	});

	it.each(['/api/reviews', '/api/reviews?tree_id=', `/api/reviews?tree_id=${'a'.repeat(101)}`])(
		'refuses %s',
		async (path) => {
			const r = await read(path, () => json([]));
			expect([r.res.status, r.body.error]).toEqual([400, 'bad_item']);
			expect(r.toDb).toEqual([]);
		}
	);

	it('says so when the database is down, and does not keep that answer', async () => {
		const r = await read('/api/reports', () => json({}, 500));
		expect([r.res.status, r.body.error]).toEqual([502, 'unavailable']);
		expect(r.res.headers.get('cache-control')).toBe('no-store');
	});

	it('keeps good answers for a minute, whatever else is in the address', async () => {
		const stored = new Map<string, Response>();
		const cache = {
			match: async (key: string) => stored.get(key)?.clone(),
			put: async (key: string, res: Response) => void stored.set(key, res),
			delete: async (key: string) => stored.delete(key)
		};
		const w = world();
		const ask = async (path: string) => {
			const later: Promise<unknown>[] = [];
			const res = await handle(get(path), env, {
				fetchFn: w.fetchFn,
				now: NOW,
				cache,
				waitUntil: (p) => later.push(p)
			});
			await Promise.all(later);
			return res;
		};
		expect((await ask('/api/reports')).headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60');
		await ask('/api/reports?x=1');
		expect(w.toDb).toHaveLength(2); // the two questions of the first visit
		await ask('/api/reviews?tree_id=a');
		await ask('/api/reviews?tree_id=b');
		await ask('/api/reviews?tree_id=a&x=1');
		expect(w.toDb).toHaveLength(6); // two questions for each tree

		// Someone who rates a tree sees it count; other trees stay as they were.
		const review = { ...ripe, type: 'tree_review', tree_id: 'a', rating: 4, token: 't' };
		await handle(post(review), env, { fetchFn: w.fetchFn, now: NOW, cache });
		expect(w.toDb).toHaveLength(7);
		await ask('/api/reviews?tree_id=b');
		expect(w.toDb).toHaveLength(7);
		await ask('/api/reviews?tree_id=a');
		expect(w.toDb).toHaveLength(9);
	});
});

describe('everything else', () => {
	it('answers unknown addresses and methods', async () => {
		const w = world();
		const ask = async (r: Request) => {
			const res = await handle(r, env, { fetchFn: w.fetchFn });
			return [res.status, (await res.json()).error, res.headers.get('allow')];
		};
		expect(await ask(get('/api/nothing'))).toEqual([404, 'not_found', null]);
		expect(await ask(get('/api/submissions'))).toEqual([405, 'wrong_method', 'POST']);
		expect(await ask(new Request('https://site.test/api/reports', { method: 'DELETE' }))).toEqual([
			405,
			'wrong_method',
			'GET'
		]);
	});

	it('says it is unavailable when a setting is missing, and logs which', async () => {
		const w = world();
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		for (const name of Object.keys(env)) {
			const res = await handle(get('/api/reports'), { ...env, [name]: '' }, { fetchFn: w.fetchFn });
			expect(res.status, name).toBe(503);
			expect(await res.json()).toEqual({ error: 'unavailable' });
			expect(log).toHaveBeenLastCalledWith('api', `missing settings: ${name}`);
		}
		log.mockRestore();
		expect(w.toDb).toEqual([]);
	});
});

describe('the contract in docs/openapi.yml', () => {
	const spec = parse(readFileSync(new URL('../docs/openapi.yml', import.meta.url), 'utf8'));
	const at = (ref: { $ref?: string }) =>
		ref.$ref
			? ref.$ref
					.slice(2)
					.split('/')
					.reduce((o, k) => o[k], spec)
			: ref;

	it('has exactly the addresses and methods the API answers', async () => {
		const found = Object.entries(spec.paths).map(([path, ops]) => [path, Object.keys(ops as object)]);
		expect(Object.fromEntries(found)).toEqual({
			'/api/submissions': ['post'],
			'/api/reports': ['get'],
			'/api/reviews': ['get']
		});
	});

	it('lists the same item types, fields and errors', () => {
		const kinds = at(spec.components.schemas.NewItem).oneOf.map(at);
		expect(kinds.flatMap((k: { properties: { type: { enum: string[] } } }) => k.properties.type.enum).sort()).toEqual(
			[...ITEM_TYPES].sort()
		);
		const fields = new Set(kinds.flatMap((k: { properties: object }) => Object.keys(k.properties)));
		expect([...fields].sort()).toEqual([...ITEM_FIELDS, 'token'].sort());
		expect([...spec.components.schemas.Error.properties.error.enum].sort()).toEqual([...ERRORS].sort());
	});

	it('has every internal reference it uses', () => {
		const refs = [...JSON.stringify(spec).matchAll(/"\$ref":"([^"]+)"/g)].map((m) => m[1]);
		for (const $ref of refs) expect(at({ $ref }), $ref).toBeDefined();
	});
});
