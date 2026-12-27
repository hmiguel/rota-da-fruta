import species from '../data/species.json' with { type: 'json' };
import { CITIES } from '../src/lib/cities.ts';
import { absoluteUrl } from '../src/lib/site.ts';
import { treePath } from '../src/lib/tree-link.ts';
import pt from '../src/lib/i18n/pt.json' with { type: 'json' };

/**
 * Keeps the review board (Jira) and the database in step; see docs/Board.md. Runs on a timer.
 * Every error and log line here must stay free of what people wrote and of the board's address.
 */
export interface BoardEnv {
	SUPABASE_URL: string;
	/** Skips every access rule: the job has to read items nobody has approved. */
	SUPABASE_SECRET_KEY: string;
	/** The three below turn the job on. A token with scopes needs https://api.atlassian.com/ex/jira/<cloud id>. */
	JIRA_URL?: string;
	JIRA_EMAIL?: string;
	JIRA_TOKEN?: string;
	ASSETS: { fetch(request: Request): Promise<Response> };
}

const PROJECT = 'FRUTA';
const SETTINGS = ['JIRA_URL', 'JIRA_EMAIL', 'JIRA_TOKEN'] as const;
const COLUMNS: Record<string, string> = {
	new: 'tracked',
	'in review': 'tracked',
	approved: 'approved',
	rejected: 'rejected',
	done: 'archived'
};
/** Cloudflare's free plan allows 50 requests a run; a new card takes two. */
const NEW_PER_RUN = 10;
const MAX_PAGES = 5;
/** With at most 50 requests, a run always ends before its claims do (5 minutes). */
const TIMEOUT_MS = 5_000;

interface Item {
	id: string;
	type: string;
	category: string;
	tree_id: string | null;
	species: string | null;
	actual_species: string | null;
	lng: number | null;
	lat: number | null;
	rating: number | null;
	note: string | null;
	lang: string;
	created_at: string;
}
const ITEM_FIELDS = 'id,type,category,tree_id,species,actual_species,lng,lat,rating,note,lang,created_at';

interface Card {
	key: string;
	fields?: { status?: { name?: string } };
	properties?: { submission?: { id?: string } };
}

interface Services {
	/** Takes items that need a card; other runs don't get them for 5 minutes. */
	claim(howMany: number): Promise<Item[]>;
	db<T>(params: Record<string, string>, change?: Record<string, unknown>): Promise<T[]>;
	jira<T>(path: string, body: unknown): Promise<T>;
}

class ServiceError extends Error {
	constructor(
		service: string,
		readonly status: number
	) {
		super(status ? `${service} answered ${status}` : `${service} did not answer`);
	}
}

export async function syncBoard(env: BoardEnv, { fetchFn = fetch }: { fetchFn?: typeof fetch } = {}): Promise<void> {
	const missing = SETTINGS.filter((name) => !env[name]);
	if (missing.length === SETTINGS.length) return;
	if (missing.length) throw new Error(`missing settings: ${missing.join(', ')}`);

	const services = connect(env, fetchFn);
	const failures: unknown[] = [];
	// One failing must not stop the other.
	for (const step of [() => copyDecisions(services), () => makeCards(services, env)])
		await step().catch((e) => failures.push(e));
	if (failures.length) throw failures[0];
}

function connect(env: BoardEnv, fetchFn: typeof fetch): Services {
	const board = new URL(env.JIRA_URL!);
	const jiraBase = board.host === 'api.atlassian.com' ? board.href.replace(/\/+$/, '') : board.origin;
	const login = new TextEncoder().encode(`${env.JIRA_EMAIL}:${env.JIRA_TOKEN}`);
	const basic = btoa(String.fromCharCode(...login));

	const ask = async (service: string, url: string, init: RequestInit) => {
		// The original error could name the address, so it is dropped on purpose.
		const res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
		if (!res?.ok) throw new ServiceError(service, res?.status ?? 0);
		return res;
	};
	const supabase = `${env.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1`;
	const headers = { apikey: env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' };
	return {
		async claim(howMany) {
			const params = new URLSearchParams({ select: ITEM_FIELDS, order: 'created_at.asc' });
			const body = JSON.stringify({ how_many: howMany });
			const res = await ask('Supabase', `${supabase}/rpc/claim_for_board?${params}`, { method: 'POST', headers, body });
			return (await res.json()) as Item[];
		},
		async db<T>(params: Record<string, string>, change?: Record<string, unknown>) {
			const url = `${supabase}/submissions?${new URLSearchParams(params)}`;
			const res = await ask(
				'Supabase',
				url,
				change
					? { method: 'PATCH', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(change) }
					: { headers }
			);
			return change ? [] : ((await res.json()) as T[]);
		},
		async jira<T>(path: string, body: unknown) {
			const res = await ask('Jira', `${jiraBase}/rest/api/3/${path}`, {
				method: 'POST',
				headers: { Authorization: `Basic ${basic}`, Accept: 'application/json', 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			return (await res.json()) as T;
		}
	};
}

async function search({ jira }: Services, jql: string, wanted: Record<string, unknown>): Promise<Card[]> {
	const found: Card[] = [];
	let nextPageToken: string | undefined;
	for (let page = 0; page < MAX_PAGES; page++) {
		const res = await jira<{ issues?: Card[]; nextPageToken?: string }>('search/jql', {
			jql: `project = ${PROJECT} AND ${jql}`,
			maxResults: 500,
			...wanted,
			...(nextPageToken && { nextPageToken })
		});
		found.push(...(res.issues ?? []));
		nextPageToken = res.nextPageToken;
		if (!nextPageToken) break;
	}
	return found;
}

const chunks = <T>(list: T[], size: number): T[][] =>
	Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

// From the board to the database

interface Tracked {
	external_ref: string;
	status: string;
	category: string;
}

async function copyDecisions(services: Services): Promise<void> {
	const { db, jira } = services;
	const columns = new Map<string, string>();
	const note = (cards: Card[]) => cards.forEach((c) => columns.set(c.key, c.fields?.status?.name ?? ''));
	const select = 'external_ref,status,category';

	note(await search(services, 'updated >= -7d', { fields: ['status'] }));
	const items = await db<Tracked>({ select, status: 'eq.tracked', external_ref: 'not.is.null' });
	// Items already decided matter only if their card moved again lately.
	const waiting = new Set(items.map((i) => i.external_ref));
	for (const keys of chunks(
		[...columns.keys()].filter((key) => !waiting.has(key)),
		200
	))
		items.push(...(await db<Tracked>({ select, external_ref: `in.(${keys.join(',')})` })));
	// Items still waiting are always looked up, however long the job was down.
	for (const issueIdsOrKeys of chunks(
		[...waiting].filter((key) => !columns.has(key)),
		100
	))
		note((await jira<{ issues?: Card[] }>('issue/bulkfetch', { issueIdsOrKeys, fields: ['status'] })).issues ?? []);

	const changes = new Map<string, string[]>();
	let gone = 0;
	let unknown = 0;
	for (const { external_ref, status, category } of items) {
		const column = columns.get(external_ref);
		let next = COLUMNS[column?.trim().toLowerCase() ?? ''];
		if (column === undefined) gone++;
		else if (!next) unknown++;
		// The database keeps feedback private, and would refuse the whole change.
		if (next === 'approved' && category === 'feedback') next = 'archived';
		if (next && next !== status) changes.set(next, [...(changes.get(next) ?? []), external_ref]);
	}
	for (const [status, keys] of changes)
		for (const some of chunks(keys, 200)) await db({ external_ref: `in.(${some.join(',')})` }, { status });

	const decided = [...changes.values()].flat().length;
	const said = [
		decided && `${decided} updated`,
		gone && `${gone} without a card`,
		unknown && `${unknown} in an unknown column`
	].filter(Boolean);
	if (said.length) console.log('board', said.join(', '));
}

// From the database to the board

async function makeCards(services: Services, env: BoardEnv): Promise<void> {
	const { claim, db, jira } = services;
	const items = await claim(NEW_PER_RUN);
	if (!items.length) return;

	// A card made earlier whose key was never saved.
	const made = new Map<string, string>();
	for (const card of await search(services, 'created >= -7d', { fields: ['id'], properties: ['submission'] })) {
		const id = card.properties?.submission?.id;
		if (id) made.set(id, card.key);
	}
	const trees = await env.ASSETS.fetch(new Request('https://assets.local/trees.json'))
		.then((res) => (res.ok ? res.text() : ''))
		.catch(() => '');

	let created = 0;
	let refused = 0;
	for (const item of items) {
		let key = made.get(item.id);
		if (!key) {
			try {
				key = (await jira<{ key: string }>('issue', newCard(item, findPlace(item, trees)))).key;
				created++;
			} catch (e) {
				// 400 is about this item only; anything else would fail for the next one too.
				if (!(e instanceof ServiceError) || e.status !== 400) throw e;
				refused++;
				continue;
			}
		}
		await db({ id: `eq.${item.id}`, status: 'eq.pending' }, { status: 'tracked', external_ref: key });
	}
	if (created) console.log('board', `${created} new`);
	if (refused) throw new Error(`Jira refused ${refused} ${refused === 1 ? 'item' : 'items'}`);
}

interface Place {
	lng: number;
	lat: number;
	address: string | null;
	city: string | undefined;
}

/** Looks one tree up in the text of trees.json: reading the whole list would take too long for the free plan. */
function findPlace({ tree_id, lng, lat }: Item, trees: string): Place | null {
	let address: string | null = null;
	if (tree_id) {
		const start = trees.indexOf(`[${JSON.stringify(tree_id)},`);
		if (start < 0) return null;
		const row = /^\["[^"]*",\d+,-?\d+,(?:null|"(?:[^"\\]|\\.)*"),-?[\d.]+,-?[\d.]+\]/.exec(
			trees.slice(start, start + 1000)
		);
		if (!row) return null;
		[, , , address, lng, lat] = JSON.parse(row[0]);
	}
	if (lng === null || lat === null) return null;
	const [x, y] = [lng, lat];
	const city = CITIES.find(({ bbox: [w, s, e, n] }) => x >= w && x <= e && y >= s && y <= n)?.name.pt;
	return { lng, lat, address, city };
}

const words = pt as Record<string, string>;
const fruit = (id: string | null) => (id ? (species.find((s) => s.id === id)?.name_pt ?? id) : null);
const stars = (n: number) => words['review.rating_value'].replace('{n}', n.toLocaleString('pt-PT'));
const date = new Intl.DateTimeFormat('pt-PT', {
	timeZone: 'Europe/Lisbon',
	day: '2-digit',
	month: '2-digit',
	year: 'numeric',
	hour: '2-digit',
	minute: '2-digit'
});

function title(item: Item, place: Place | null): string {
	if (item.category === 'feedback') return words[`feedback.${item.type}`] ?? item.type;
	const what =
		item.type === 'tree_review'
			? `Opinião ${stars(item.rating ?? 0)}`
			: item.type === 'missing_tree'
				? 'Falta uma árvore'
				: (words[`report.${item.type}`] ?? item.type);
	return `${what}: ${[fruit(item.species), place?.city].filter(Boolean).join(', ')}`;
}

type Node = Record<string, unknown>;
const line = (...content: Node[]): Node => ({ type: 'paragraph', content });
const plain = (text: string, ...marks: Node[]): Node => ({ type: 'text', text, ...(marks.length && { marks }) });

/** A card in Jira's own document format, where text is never read as formatting. */
function newCard(item: Item, place: Place | null) {
	const facts: [string, string | null | undefined][] = [
		['Fruto no mapa', fruit(item.species)],
		['Fruto indicado', fruit(item.actual_species)],
		['Estrelas', item.rating === null ? null : stars(item.rating)],
		['Morada', place?.address],
		['Cidade', place?.city],
		['Data', date.format(new Date(item.created_at))],
		['Língua', item.lang],
		['Árvore', item.tree_id],
		['Envio', item.id]
	];
	const content = (item.note ?? '')
		.split(/\r?\n/)
		.filter((text) => text.trim())
		.map((text) => line(plain(text)));
	for (const [name, value] of facts)
		if (value) content.push(line(plain(`${name}: `, { type: 'strong' }), plain(value)));
	if (item.tree_id) {
		const href = absoluteUrl(treePath(item.tree_id, 'pt'));
		content.push(line(plain('Ver na Rota da Fruta', { type: 'link', attrs: { href } })));
	}
	if (place) {
		const { lat, lng } = place;
		const href = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=19/${lat}/${lng}`;
		content.push(line(plain('Ver no mapa', { type: 'link', attrs: { href } })));
	}
	return {
		fields: {
			project: { key: PROJECT },
			issuetype: { name: 'Task' },
			summary: title(item, place),
			labels: [item.category, item.type],
			description: { type: 'doc', version: 1, content }
		},
		properties: [{ key: 'submission', value: { id: item.id } }]
	};
}
