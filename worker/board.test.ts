import { beforeEach, describe, expect, it, vi } from 'vitest';
import { syncBoard, type BoardEnv } from './board.ts';

const FIG = '12ec11e7-1b72-478f-a2a1-a05420173218';
const TREES = `{"species":["fig"],"parishes":["Olivais"],"trees":[["${FIG}",0,0,"Rua [A] \\"B\\"",-9.10793,38.76723],["porto:1",0,-1,null,-8.61,41.15]]}`;

type Row = Record<string, unknown> & { id: string; status: string; external_ref: string | null };
interface Card {
	key: string;
	status: string;
	recent: boolean;
	body?: { fields: Record<string, any>; properties: { key: string; value: unknown }[] };
}

let rows: Row[];
let cards: Card[];
let locked: boolean;
let calls: { method: string; url: URL; headers: Headers; body: any }[];
/** Answers instead of the fakes when it returns something. */
let instead: (method: string, url: URL, body: any) => Response | undefined;

const env = (over: Partial<BoardEnv> = {}): BoardEnv => ({
	SUPABASE_URL: 'https://db.test/',
	SUPABASE_SECRET_KEY: 'db-secret',
	JIRA_URL: 'https://board.test/jira',
	JIRA_EMAIL: 'me@board.test',
	JIRA_TOKEN: 'token',
	ASSETS: { fetch: async () => new Response(TREES) },
	...over
});

const row = (id: string, over: Partial<Row> = {}): Row => ({
	id,
	type: 'gone',
	category: 'report',
	tree_id: 'porto:1',
	species: 'fig',
	actual_species: null,
	rating: null,
	note: null,
	lang: 'pt',
	created_at: '2026-07-27T23:30:00+00:00',
	status: 'pending',
	external_ref: null,
	...over
});

/** The few PostgREST filters the job uses. */
function matches(r: Row, params: URLSearchParams): boolean {
	return [...params].every(([k, v]) => {
		if (['select', 'order', 'limit'].includes(k)) return true;
		if (v === 'is.null') return r[k] === null;
		if (v === 'not.is.null') return r[k] !== null;
		if (v.startsWith('eq.')) return r[k] === v.slice(3);
		if (v.startsWith('in.(')) return v.slice(4, -1).split(',').includes(String(r[k]));
		throw new Error(`filter ${k}=${v}`);
	});
}

const fetchFn = (async (input: string, init: RequestInit = {}) => {
	const url = new URL(input);
	const method = init.method ?? 'GET';
	const body = init.body ? JSON.parse(init.body as string) : undefined;
	calls.push({ method, url, headers: new Headers(init.headers), body });
	const special = instead(method, url, body);
	if (special) return special;
	if (url.pathname === '/rest/v1/rpc/take_board_lock') {
		const free = !locked;
		locked = true;
		return Response.json(free);
	}
	if (url.pathname === '/rest/v1/rpc/release_board_lock') {
		locked = false;
		return new Response(null, { status: 204 });
	}
	if (url.host === 'db.test') {
		const found = rows.filter((r) => matches(r, url.searchParams));
		if (method === 'PATCH') {
			for (const r of found) Object.assign(r, body);
			return new Response(null, { status: 204 });
		}
		return Response.json(found.slice(0, Number(url.searchParams.get('limit') ?? 1000)));
	}
	const show = (c: Card) => ({
		key: c.key,
		fields: { status: { name: c.status } },
		properties: Object.fromEntries((c.body?.properties ?? []).map((p) => [p.key, p.value]))
	});
	switch (url.pathname) {
		case '/rest/api/3/search/jql':
			return Response.json({ issues: cards.filter((c) => c.recent).map(show), isLast: true });
		case '/rest/api/3/issue/bulkfetch':
			return Response.json({ issues: cards.filter((c) => body.issueIdsOrKeys.includes(c.key)).map(show) });
		case '/rest/api/3/issue': {
			const card = { key: `FRUTA-${100 + cards.length}`, status: 'New', recent: true, body };
			cards.push(card);
			return Response.json({ id: '1', key: card.key }, { status: 201 });
		}
	}
	throw new Error(`unexpected ${method} ${url}`);
}) as typeof fetch;

const run = (over: Partial<BoardEnv> = {}) => syncBoard(env(over), { fetchFn });
const text = (node: any): string => node.text ?? (node.content ?? []).map(text).join(node.type === 'doc' ? '\n' : '');
const created = () => calls.filter((c) => c.url.pathname === '/rest/api/3/issue');

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	rows = [];
	cards = [];
	locked = false;
	calls = [];
	instead = () => undefined;
	log?.mockRestore();
	log = vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('settings', () => {
	it('does nothing when the board is not set up', async () => {
		await run({ JIRA_URL: undefined, JIRA_EMAIL: undefined, JIRA_TOKEN: undefined });
		expect(calls).toEqual([]);
	});

	it('says which setting is missing when only some are there', async () => {
		await expect(run({ JIRA_TOKEN: '' })).rejects.toThrow('missing settings: JIRA_TOKEN');
		expect(calls).toEqual([]);
	});

	it("uses the site's address without its path, but keeps the path a scoped token needs", async () => {
		await run();
		expect(calls.some((c) => c.url.href === 'https://board.test/rest/api/3/search/jql')).toBe(true);
		calls = [];
		instead = (_, url) => (url.host === 'api.atlassian.com' ? Response.json({ issues: [], isLast: true }) : undefined);
		await run({ JIRA_URL: 'https://api.atlassian.com/ex/jira/abc-1/' });
		expect(calls.some((c) => c.url.href === 'https://api.atlassian.com/ex/jira/abc-1/rest/api/3/search/jql')).toBe(
			true
		);
	});

	it('never sends one service the key of the other', async () => {
		rows = [row('a')];
		await run();
		for (const c of calls) {
			const sent = JSON.stringify([...c.headers]);
			expect(sent.includes('db-secret')).toBe(c.url.host === 'db.test');
			expect(sent.includes(btoa('me@board.test:token'))).toBe(c.url.host === 'board.test');
		}
	});
});

describe('one run at a time', () => {
	it('does nothing while another run has the lock', async () => {
		rows = [row('a')];
		locked = true;
		await run();
		expect(calls.map((c) => c.url.pathname)).toEqual(['/rest/v1/rpc/take_board_lock']);
	});

	it('makes one card when two runs start together', async () => {
		rows = [row('a')];
		await Promise.all([run(), run()]);
		expect(created()).toHaveLength(1);
	});

	it('frees the lock when it worked, and lets it expire when it failed', async () => {
		await run();
		expect(locked).toBe(false);
		instead = (_, url) => (url.host === 'board.test' ? new Response('', { status: 401 }) : undefined);
		await expect(run()).rejects.toThrow('Jira answered 401');
		expect(locked).toBe(true);
	});
});

describe('new cards', () => {
	it('makes a card for a report, and remembers which', async () => {
		rows = [row('a', { type: 'wrong_species', tree_id: FIG, actual_species: 'olive', note: 'Linha 1\nLinha 2' })];
		await run();
		const { fields, properties } = created()[0].body;
		expect(fields).toMatchObject({
			project: { key: 'FRUTA' },
			issuetype: { name: 'Task' },
			summary: 'É outro fruto: Figo, Lisboa',
			labels: ['report', 'wrong_species']
		});
		expect(properties).toEqual([{ key: 'submission', value: { id: 'a' } }]);
		const said = text(fields.description);
		for (const part of ['Linha 1', 'Linha 2', 'Azeitona', 'Rua [A] "B"', '28/07/2026', 'a'])
			expect(said).toContain(part);
		expect(JSON.stringify(fields.description)).toContain(
			'https://www.openstreetmap.org/?mlat=38.76723&mlon=-9.10793#map=19/38.76723/-9.10793'
		);
		expect(rows[0]).toMatchObject({ status: 'tracked', external_ref: 'FRUTA-100' });
	});

	it('titles a written review with its stars, and feedback with its kind', async () => {
		rows = [
			row('a', { type: 'tree_review', category: 'review', rating: 4.5, note: 'Boa' }),
			row('b', { type: 'idea', category: 'feedback', tree_id: null, species: null, note: 'Mais cidades' })
		];
		await run();
		expect(created().map((c) => c.body.fields.summary)).toEqual(['Opinião 4,5 em 5: Figo, Porto', 'Uma ideia']);
		expect(created().map((c) => c.body.fields.labels)).toEqual([
			['review', 'tree_review'],
			['feedback', 'idea']
		]);
	});

	it('leaves decided items alone, so stars without a note never get a card', async () => {
		rows = [row('a', { type: 'tree_review', category: 'review', rating: 4, status: 'approved' })];
		await run();
		expect(created()).toEqual([]);
	});

	it('never reads the sender code', async () => {
		rows = [row('a')];
		await run();
		const selects = calls
			.filter((c) => c.url.host === 'db.test' && c.method === 'GET')
			.map((c) => c.url.searchParams.get('select'));
		expect(selects.length).toBeGreaterThan(0);
		for (const s of selects) expect(s).toMatch(/^(?!.*(\*|sender))/);
	});

	it('takes 10 at a time, oldest first', async () => {
		rows = Array.from({ length: 12 }, (_, i) => row(`r${i}`));
		await run();
		expect(created()).toHaveLength(10);
		const read = calls.find((c) => c.url.searchParams.get('status') === 'eq.pending' && c.method === 'GET')!;
		expect(read.url.searchParams.get('order')).toBe('created_at.asc');
	});

	it('does not make a second card when saving the first one failed', async () => {
		rows = [row('a')];
		instead = (method, url) =>
			method === 'PATCH' && url.host === 'db.test' ? new Response('', { status: 500 }) : undefined;
		await expect(run()).rejects.toThrow('Supabase answered 500');
		instead = () => undefined;
		locked = false; // it expired
		await run();
		expect(created()).toHaveLength(1);
		expect(rows[0]).toMatchObject({ status: 'tracked', external_ref: 'FRUTA-100' });
	});

	it('still makes the card when the tree list is unavailable or no longer has the tree', async () => {
		rows = [row('a', { tree_id: 'gone-tree' }), row('b')];
		await run({ ASSETS: { fetch: async () => new Response('', { status: 404 }) } });
		expect(created().map((c) => c.body.fields.summary)).toEqual(['Não está aqui: Figo', 'Não está aqui: Figo']);
	});

	it('goes on when Jira refuses one item, and stops when it refuses us', async () => {
		rows = [row('bad', { note: 'x' }), row('good')];
		instead = (_, url, body) =>
			url.pathname === '/rest/api/3/issue' && body.properties[0].value.id === 'bad'
				? new Response('', { status: 400 })
				: undefined;
		await expect(run()).rejects.toThrow('Jira refused 1 item');
		expect(rows.map((r) => r.status)).toEqual(['pending', 'tracked']);
		rows = [row('a'), row('b')];
		locked = false;
		calls = [];
		instead = (_, url) => (url.pathname === '/rest/api/3/issue' ? new Response('', { status: 429 }) : undefined);
		await expect(run()).rejects.toThrow('Jira answered 429');
		expect(created()).toHaveLength(1);
	});
});

describe('decisions', () => {
	const tracked = (id: string, n: number, over: Partial<Row> = {}) =>
		row(id, { status: 'tracked', external_ref: `FRUTA-${n}`, ...over });
	const card = (n: number, status: string, recent = true): Card => ({ key: `FRUTA-${n}`, status, recent });

	it('copies each column to its status', async () => {
		rows = [1, 2, 3, 4, 5].map((n) => tracked(`r${n}`, n));
		cards = [card(1, 'New'), card(2, 'In review'), card(3, 'Approved'), card(4, 'Rejected'), card(5, 'Done')];
		await run();
		expect(rows.map((r) => r.status)).toEqual(['tracked', 'tracked', 'approved', 'rejected', 'archived']);
	});

	it('follows a card that changes its mind', async () => {
		rows = [tracked('a', 1, { status: 'approved' }), tracked('b', 2, { status: 'rejected' })];
		cards = [card(1, 'Done'), card(2, 'In review')];
		await run();
		expect(rows.map((r) => r.status)).toEqual(['archived', 'tracked']);
	});

	it('keeps feedback private when its card is approved, without blocking the others', async () => {
		rows = [tracked('a', 1, { type: 'idea', category: 'feedback' }), tracked('b', 2)];
		cards = [card(1, 'Approved'), card(2, 'Approved')];
		await run();
		expect(rows.map((r) => r.status)).toEqual(['archived', 'approved']);
	});

	it('finds a decision made long ago, for when the job was down', async () => {
		rows = [tracked('a', 1)];
		cards = [card(1, 'Approved', false)];
		await run();
		expect(rows[0].status).toBe('approved');
	});

	it('writes nothing when nothing changed', async () => {
		rows = [tracked('a', 1), tracked('b', 2, { status: 'approved' })];
		cards = [card(1, 'New'), card(2, 'Approved')];
		await run();
		expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
	});

	it('leaves an item alone when its card is gone or in a column it does not know', async () => {
		rows = [tracked('a', 1), tracked('b', 2)];
		cards = [card(2, 'Blocked')];
		await run();
		expect(rows.map((r) => r.status)).toEqual(['tracked', 'tracked']);
		expect(log).toHaveBeenCalledWith('board', '1 without a card, 1 in an unknown column');
	});

	it('reads every page', async () => {
		rows = [tracked('a', 1, { status: 'approved' })];
		instead = (_, url, body) => {
			if (url.pathname !== '/rest/api/3/search/jql') return;
			return body.nextPageToken === 'two'
				? Response.json({ issues: [{ key: 'FRUTA-1', fields: { status: { name: 'Rejected' } } }], isLast: true })
				: Response.json({ issues: [], nextPageToken: 'two', isLast: false });
		};
		await run();
		expect(rows[0].status).toBe('rejected');
	});
});

it('never says what people wrote, or where the board is, when it fails or logs', async () => {
	rows = [row('a', { note: 'segredo' })];
	instead = (_, url) => {
		if (url.pathname === '/rest/api/3/issue') throw new TypeError('fetch failed: board.test segredo');
		return undefined;
	};
	const error = await run().catch((e) => e);
	expect(String(error)).toContain('Jira did not answer');
	expect(`${error} ${error.cause ?? ''} ${JSON.stringify(log.mock.calls)}`).not.toMatch(/segredo|board\.test/);
});
