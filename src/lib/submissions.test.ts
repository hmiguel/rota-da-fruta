import { afterEach, describe, expect, test, vi } from 'vitest';
import { loadReports, loadReviews, sendItem, type NewItem } from './submissions.ts';

const ripe: NewItem = { type: 'ripe', tree_id: 'porto:1', species: 'fig' };

/** A fetch that records its calls and answers with `answer`. */
function fake(answer: () => Response | Promise<Response>) {
	const calls: { url: string; init?: RequestInit }[] = [];
	const fetchFn = (async (url: string, init?: RequestInit) => {
		calls.push({ url, init });
		return answer();
	}) as typeof fetch;
	return { calls, fetchFn };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => vi.unstubAllGlobals());

describe('sendItem', () => {
	const bodyOf = async (item: NewItem) => {
		const { calls, fetchFn } = fake(() => new Response(null, { status: 201 }));
		expect(await sendItem(item, 'token', 'pt', fetchFn)).toBe('sent');
		return { call: calls[0], body: JSON.parse(calls[0].init!.body as string) };
	};

	test('posts the item with its language and the bot check to our own API', async () => {
		const { call, body } = await bodyOf(ripe);
		expect(call.url).toBe('/api/submissions');
		expect(call.init!.method).toBe('POST');
		expect(new Headers(call.init!.headers).get('content-type')).toBe('application/json');
		expect(call.init!.signal).toBeInstanceOf(AbortSignal);
		expect(body).toEqual({ ...ripe, lang: 'pt', token: 'token' });
	});

	test('trims the note and leaves out a blank one', async () => {
		expect((await bodyOf({ ...ripe, note: '  Olá \n' })).body.note).toBe('Olá');
		expect((await bodyOf({ ...ripe, note: '  \n' })).body).not.toHaveProperty('note');
	});

	test.each([
		[json({ error: 'sender_limit' }, 429), 'sender_limit'],
		[json({ error: 'daily_limit' }, 429), 'daily_limit'],
		[json({ error: 'backlog_limit' }, 429), 'backlog_limit'],
		[json({ error: 'bot_check' }, 403), 'bot_check'],
		[json({ error: 'already_rated' }, 409), 'already_rated'],
		[json({ error: 'other_site' }, 403), 'failed'],
		[json({ error: 'bad_item' }, 400), 'failed'],
		[json({ error: 'unavailable' }, 502), 'failed'],
		[new Response('<html>', { status: 429 }), 'failed'],
		[json(null, 500), 'failed']
	])('answer %# gives %s', async (answer, result) => {
		expect(await sendItem(ripe, 'token', 'pt', fake(() => answer).fetchFn)).toBe(result);
	});

	test('tells being offline from other failures', async () => {
		const { fetchFn } = fake(() => Promise.reject(new TypeError('Failed to fetch')));
		vi.stubGlobal('navigator', { onLine: false });
		expect(await sendItem(ripe, 'token', 'pt', fetchFn)).toBe('offline');
		vi.stubGlobal('navigator', { onLine: true });
		expect(await sendItem(ripe, 'token', 'pt', fetchFn)).toBe('failed');
	});
});

test('loadReports gives the condition of each tree and the trees with a warning', async () => {
	const at = '2026-11-12T09:00:00+00:00';
	const { calls, fetchFn } = fake(() =>
		json({ latest: [{ tree_id: 'a', kind: 'ripe', at }], warnings: [{ tree_id: 'b', kind: 'gone', at }] })
	);
	const { latest, warnings } = await loadReports(fetchFn);
	expect(calls.map((c) => c.url)).toEqual(['/api/reports']);
	expect([...latest]).toEqual([['a', { kind: 'ripe', at }]]);
	expect([...warnings]).toEqual([['b', { kind: 'gone', at }]]);
	await expect(loadReports(fake(() => json({}, 502)).fetchFn)).rejects.toThrow();
});

test('loadReviews asks for one tree', async () => {
	const review = { id: '1', type: 'ripe', rating: null, note: null, at: '2026-11-10T09:00:00+00:00' };
	const answer = { rating: { average: 4, count: 1 }, entries: [review] };
	const { calls, fetchFn } = fake(() => json(answer));
	expect(await loadReviews('a&b=c', fetchFn)).toEqual(answer);
	expect(calls[0].url).toBe('/api/reviews?tree_id=a%26b%3Dc');
	await expect(loadReviews('a', fake(() => json({}, 502)).fetchFn)).rejects.toThrow();
});

test('reads never use an answer the browser saved: it may be old, or from before an update', async () => {
	const asked: (RequestCache | undefined)[] = [];
	const answer = { latest: [], warnings: [], rating: null, entries: [] };
	const fetchFn = (async (_: RequestInfo | URL, init?: RequestInit) => {
		asked.push(init?.cache);
		return Response.json(answer);
	}) as typeof fetch;
	await loadReports(fetchFn);
	await loadReviews('a', fetchFn);
	expect(asked).toEqual(['no-store', 'no-store']);
});
