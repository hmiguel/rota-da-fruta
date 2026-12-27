import { REPORT_TTL_DAYS } from '../src/lib/season.ts';

/**
 * The site's API, between the browser and Supabase. The contract is docs/openapi.yml.
 * Runs as a Cloudflare Pages Function (functions/api), and in `npm run dev` and `preview` through
 * api/vite-plugin.ts, so it only uses web standards.
 */
export interface Env {
	SUPABASE_URL: string;
	/** For reading: the database then gives approved items only, whatever we ask. */
	SUPABASE_PUBLISHABLE_KEY: string;
	/** For sending. Skips every access rule: never use it to read. */
	SUPABASE_SECRET_KEY: string;
	TURNSTILE_SECRET_KEY: string;
}

const SETTINGS = [
	'SUPABASE_URL',
	'SUPABASE_PUBLISHABLE_KEY',
	'SUPABASE_SECRET_KEY',
	'TURNSTILE_SECRET_KEY'
] as const satisfies (keyof Env)[];

export interface Extras {
	fetchFn?: typeof fetch;
	now?: Date;
	/** Where good answers are kept (Cloudflare's cache). */
	cache?: {
		match(key: string): Promise<Response | undefined>;
		put(key: string, res: Response): Promise<void>;
		delete(key: string): Promise<unknown>;
	};
	/** Lets work finish after the answer is sent. */
	waitUntil?: (work: Promise<unknown>) => void;
}

const TREE_TYPES = ['ripe', 'picked', 'gone', 'wrong_species', 'not_public', 'tree_review'];
export const ITEM_TYPES = [...TREE_TYPES, 'idea', 'problem', 'other'];
const TEXT_FIELDS = ['type', 'tree_id', 'species', 'actual_species', 'note', 'lang'];
export const ITEM_FIELDS = [...TEXT_FIELDS, 'rating'];

const LIMITS = ['sender_limit', 'daily_limit', 'backlog_limit'] as const;
export const ERRORS = [
	...LIMITS,
	'already_rated',
	'bad_item',
	'bot_check',
	'other_site',
	'too_large',
	'not_found',
	'wrong_method',
	'unavailable'
] as const;
type ErrorCode = (typeof ERRORS)[number];

/** A 500 character note and Turnstile's longest token (2048) fit well inside. */
const MAX_BODY = 8192;
const TIMEOUT_MS = 8_000;

class Refusal extends Error {
	constructor(
		readonly status: number,
		readonly code: ErrorCode,
		readonly headers: Record<string, string> = {},
		/** For our log only. */
		detail: string = code
	) {
		super(detail);
	}
}

export async function handle(request: Request, env: Env, extras: Extras = {}): Promise<Response> {
	try {
		return await route(request, env, extras);
	} catch (e) {
		const r = e instanceof Refusal ? e : new Refusal(502, 'unavailable');
		if (r.status >= 500) console.error('api', e instanceof Error ? e.message : e);
		return Response.json(
			{ error: r.code },
			{ status: r.status, headers: { 'Cache-Control': 'no-store', ...r.headers } }
		);
	}
}

async function route(request: Request, env: Env, extras: Extras): Promise<Response> {
	const url = new URL(request.url);
	const only = (method: string) => {
		if (request.method !== method) throw new Refusal(405, 'wrong_method', { Allow: method });
		const missing = SETTINGS.filter((name) => !env[name]);
		if (missing.length) throw new Refusal(503, 'unavailable', {}, `missing settings: ${missing.join(', ')}`);
	};
	switch (url.pathname.replace(/\/$/, '')) {
		case '/api/submissions':
			only('POST');
			return send(request, url, env, extras);
		case '/api/reports':
			only('GET');
			return cached(`${url.origin}/api/reports?v=2`, extras, () => reports(env, extras));
		case '/api/reviews': {
			only('GET');
			const tree = url.searchParams.get('tree_id') ?? '';
			if (!tree || tree.length > 100) throw new Refusal(400, 'bad_item');
			return cached(reviewsKey(url, tree), extras, () => reviews(tree, env, extras));
		}
		default:
			throw new Refusal(404, 'not_found');
	}
}

// Sending

async function send(request: Request, url: URL, env: Env, extras: Extras): Promise<Response> {
	if (request.headers.get('Origin') !== url.origin) throw new Refusal(403, 'other_site');
	const { item, token } = readItem(await readBody(request));
	await checkPerson(token, env, extras);
	const sender = await senderCode(request.headers.get('CF-Connecting-IP') ?? '', env, extras.now ?? new Date());
	const res = await (extras.fetchFn ?? fetch)(`${base(env)}/rest/v1/submissions`, {
		method: 'POST',
		headers: { apikey: env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
		body: JSON.stringify({ ...item, sender }),
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	if (res.ok) {
		// So whoever sent a rating sees it count. Elsewhere in the world it can take the usual minute.
		if (item.type === 'tree_review')
			await extras.cache?.delete(reviewsKey(url, item.tree_id as string)).catch(() => {});
		return new Response(null, { status: 201, headers: { 'Cache-Control': 'no-store' } });
	}

	const { code = '', message } = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
	const limit = LIMITS.find((l) => l === message);
	if (res.status === 429 && limit) throw new Refusal(429, limit);
	if (res.status === 409 && message === 'already_rated') throw new Refusal(409, message);
	// Postgres classes 22 and 23: a value of the wrong kind, or one a rule doesn't allow.
	if (/^2[23]/.test(code)) throw new Refusal(400, 'bad_item');
	throw new Error(`Supabase answered ${res.status} ${code}`);
}

async function readBody(request: Request): Promise<unknown> {
	if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY) throw new Refusal(413, 'too_large');
	const body = await request.arrayBuffer();
	if (body.byteLength > MAX_BODY) throw new Refusal(413, 'too_large');
	try {
		return JSON.parse(new TextDecoder().decode(body));
	} catch {
		throw new Refusal(400, 'bad_item');
	}
}

/** Takes known fields only, so nobody can set a status. The database checks which go together. */
function readItem(body: unknown): { item: Record<string, unknown>; token: string } {
	if (typeof body !== 'object' || body === null) throw new Refusal(400, 'bad_item');
	const given = body as Record<string, unknown>;
	const item: Record<string, unknown> = {};
	for (const field of ITEM_FIELDS) {
		const value = given[field];
		if (value === undefined) continue;
		if (typeof value !== (field === 'rating' ? 'number' : 'string')) throw new Refusal(400, 'bad_item');
		item[field] = value;
	}
	if (!ITEM_TYPES.includes(item.type as string)) throw new Refusal(400, 'bad_item');
	const { token } = given;
	if (typeof token !== 'string' || !token || token.length > 2048) throw new Refusal(403, 'bot_check');
	return { item, token };
}

async function checkPerson(token: string, env: Env, { fetchFn = fetch }: Extras): Promise<void> {
	const res = await fetchFn('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token }),
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	const verdict = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
	if (verdict.success === true) return;
	const codes = verdict['error-codes'] ?? [];
	// Only these are about the token. Anything else is a fault of ours or Cloudflare's.
	if (codes.some((c) => ['missing-input-response', 'invalid-input-response', 'timeout-or-duplicate'].includes(c)))
		throw new Refusal(403, 'bot_check');
	throw new Error(`Turnstile answered ${res.status} ${codes.join(' ')}`);
}

const lisbonDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon', dateStyle: 'short' });

/** A code for this address that can't be turned back without the secret, and changes every Lisbon day. */
async function senderCode(ip: string, env: Env, now: Date): Promise<string> {
	const bytes = (s: string) => new TextEncoder().encode(s);
	const hmac = { name: 'HMAC', hash: 'SHA-256' };
	const key = await crypto.subtle.importKey('raw', bytes(env.SUPABASE_SECRET_KEY), hmac, false, ['sign']);
	const code = await crypto.subtle.sign('HMAC', key, bytes(`sender ${lisbonDay.format(now)} ${network(ip)}`));
	return [...new Uint8Array(code)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** An IPv6 connection has countless addresses; its first four groups stay the same. */
function network(ip: string): string {
	if (!ip.includes(':') || ip.includes('.')) return ip;
	const [start, end] = ip.split('::').map((part) => (part ? part.split(':') : []));
	const groups = end ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end] : start;
	return groups
		.slice(0, 4)
		.map((g) => parseInt(g, 16).toString(16))
		.join(':');
}

// Reading

const base = (env: Env) => env.SUPABASE_URL.replace(/\/+$/, '');

/** Reads one table or view with the public key. */
async function read<T>(env: Env, from: string, params: Record<string, string>, extras: Extras): Promise<T[]> {
	const res = await (extras.fetchFn ?? fetch)(`${base(env)}/rest/v1/${from}?${new URLSearchParams(params)}`, {
		headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
		signal: AbortSignal.timeout(TIMEOUT_MS)
	});
	if (!res.ok) throw new Error(`Supabase answered ${res.status}`);
	return (await res.json()) as T[];
}

/** Approved items, newest first. */
const load = <T>(env: Env, params: Record<string, string>, extras: Extras) =>
	read<T>(env, 'submissions', { ...params, order: 'created_at.desc' }, extras);

async function reports(env: Env, extras: Extras) {
	const since = new Date((extras.now ?? new Date()).getTime() - REPORT_TTL_DAYS * 86_400_000).toISOString();
	type Row<T> = { tree_id: string; type: T; created_at: string };
	const select = 'tree_id,type,created_at';
	const [conditions, problems] = await Promise.all([
		load<Row<'ripe' | 'picked'>>(
			env,
			{ select, type: 'in.(ripe,picked)', created_at: `gte.${since}`, limit: '1000' },
			extras
		),
		load<Row<'gone' | 'wrong_species' | 'not_public'>>(
			env,
			{ select, type: 'in.(gone,wrong_species,not_public)', limit: '1000' },
			extras
		)
	]);
	const latest = new Map<string, { tree_id: string; kind: 'ripe' | 'picked'; at: string }>();
	for (const { tree_id, type, created_at } of conditions) {
		const known = latest.get(tree_id);
		if (!known || Date.parse(created_at) > Date.parse(known.at))
			latest.set(tree_id, { tree_id, kind: type, at: created_at });
	}
	const warnings = problems
		.filter((p, i) => problems.findIndex((o) => o.tree_id === p.tree_id) === i)
		.map(({ tree_id, type, created_at }) => ({ tree_id, kind: type, at: created_at }));
	return { latest: [...latest.values()], warnings };
}

/** `v` changes with the shape of the answer, so a new version of the site never gets an old one. */
const reviewsKey = (url: URL, tree: string) => `${url.origin}/api/reviews?v=5&tree_id=${encodeURIComponent(tree)}`;

/** Every rating counts in the average straight away; what people wrote shows once approved. */
async function reviews(tree: string, env: Env, extras: Extras) {
	const tree_id = `eq.${tree}`;
	const [ratings, entries] = await Promise.all([
		read<{ average: number; count: number }>(env, 'tree_ratings', { select: 'average,count', tree_id }, extras),
		load<{ id: string; type: string; rating: number | null; note: string | null; created_at: string }>(
			env,
			{
				select: 'id,type,rating,note,created_at',
				tree_id,
				// Stars without a comment only count in the average.
				or: '(type.neq.tree_review,note.not.is.null)',
				limit: '20'
			},
			extras
		)
	]);
	return { rating: ratings[0] ?? null, entries: entries.map(({ created_at, ...r }) => ({ ...r, at: created_at })) };
}

/** Kept by Cloudflare for a minute, but not by the browser: a reload shows what's there now. */
async function cached(key: string, { cache, waitUntil }: Extras, make: () => Promise<unknown>): Promise<Response> {
	const hit = await cache?.match(key);
	if (hit) return hit;
	const res = Response.json(await make(), { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60' } });
	if (cache) waitUntil?.(cache.put(key, res.clone()));
	return res;
}
