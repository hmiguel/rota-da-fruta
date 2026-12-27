import { test as base, type BrowserContext, type Page } from '@playwright/test';

export { expect } from '@playwright/test';
export type { APIRequestContext, Page } from '@playwright/test';

/** Our API, which the tests answer for. */
export const API = '**/api/**';

export type Row = { type: string; tree_id: string; created_at: string } & Record<string, unknown>;
/** Status 0 fails like a lost connection; `delay` is in milliseconds. */
type Answer = { status: number; body?: unknown; delay?: number };

/**
 * Answers for the API: reads give the approved `rows` that match, sending gives `post`.
 * Returns what was sent, the bot check `tokens` that came with it, and the addresses read.
 * Change `post` on the result to change later answers.
 */
export async function fakeApi(
	on: Page | BrowserContext,
	{ rows = [] as Row[], post = { status: 201 } as Answer } = {}
) {
	const db = { rows, post, sent: [] as Record<string, unknown>[], tokens: [] as string[], reads: [] as string[] };
	await on.route(API, async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (request.method() === 'POST') {
			const { token, ...item } = request.postDataJSON();
			db.sent.push(item);
			db.tokens.push(token);
			const { status, body, delay } = db.post;
			if (delay) await new Promise((r) => setTimeout(r, delay));
			if (!status) return route.abort();
			return route.fulfill({ status, contentType: 'application/json', body: body ? JSON.stringify(body) : '' });
		}
		db.reads.push(url.pathname);
		const newest = [...db.rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
		if (url.pathname === '/api/reviews') {
			const mine = newest.filter((r) => r.type === 'tree_review' && r.tree_id === url.searchParams.get('tree_id'));
			const sum = mine.reduce((n, r) => n + (r.rating as number), 0);
			return route.fulfill({
				json: {
					rating: mine.length ? { average: Math.round((sum / mine.length) * 10) / 10, count: mine.length } : null,
					// `waiting`: a note nobody approved yet. The API gives its stars, never the note.
					entries: newest
						.filter((r) => r.tree_id === url.searchParams.get('tree_id') && !r.waiting)
						.filter((r) => r.type !== 'tree_review' || r.note)
						.map(({ id, type, rating, note, created_at }) => ({
							id: id ?? `${type} ${created_at}`,
							type,
							rating: rating ?? null,
							note: note ?? null,
							at: created_at
						}))
				}
			});
		}
		const conditions = newest.filter((r) => r.type === 'ripe' || r.type === 'picked');
		return route.fulfill({
			json: {
				latest: conditions
					.filter((r, i) => conditions.findIndex((o) => o.tree_id === r.tree_id) === i)
					.map(({ tree_id, type, created_at }) => ({ tree_id, kind: type, at: created_at })),
				warnings: newest
					.filter((r) => !r.waiting && ['gone', 'wrong_species', 'not_public'].includes(r.type))
					.map(({ tree_id, type, created_at }) => ({ tree_id, kind: type, at: created_at }))
			}
		});
	});
	return db;
}

/**
 * Stands in for Cloudflare's bot check. `window.__bot` says how it goes: by default it passes by itself,
 * 'box' asks for a tick first, and 'refuse' never passes.
 */
const TURNSTILE = `
	let count = 0;
	const widgets = {};
	const start = (w) => {
		w.el.replaceChildren();
		const pass = () => w.o.callback('token-' + ++count);
		if (window.__bot === 'refuse') setTimeout(() => w.o['error-callback']('600010'));
		else if (window.__bot === 'box') {
			setTimeout(() => {
				w.o['before-interactive-callback']();
				const b = document.createElement('button');
				b.type = 'button';
				b.textContent = 'Sou uma pessoa';
				b.style.cssText = 'width:300px;height:65px';
				b.dataset.testid = 'bot-box';
				b.onclick = () => {
					w.o['after-interactive-callback']?.();
					setTimeout(pass, 500); // Cloudflare takes a moment
				};
				w.el.append(b);
			});
		} else setTimeout(pass);
	};
	window.turnstile = {
		render(el, o) {
			const id = 'w' + Object.keys(widgets).length;
			start((widgets[id] = { el, o }));
			return id;
		},
		reset: (id) => start(widgets[id]),
		remove: (id) => widgets[id].el.replaceChildren()
	};
`;

/**
 * Tests never load analytics: no fake hits in the stats, and no third-party timing in the results.
 * They also start as returning visitors, past the first-visit welcome, unless a test asks for
 * `test.use({ welcomed: false })`.
 */
export const test = base.extend<{ welcomed: boolean }>({
	welcomed: [true, { option: true }],
	context: async ({ context, welcomed }, use) => {
		await context.route(/googletagmanager\.com|google-analytics\.com/, (route) => route.abort());
		await context.route('https://challenges.cloudflare.com/**', (route) =>
			route.fulfill({ contentType: 'text/javascript', body: TURNSTILE })
		);
		await fakeApi(context);
		if (welcomed) await context.addInitScript(() => localStorage.setItem('rota-boas-vindas', '1'));
		await use(context);
	}
});

/** Shows the rarer reports on a tree's card, if they aren't showing yet. */
export async function openProblems(page: Page) {
	const more = page.getByTestId('report-more');
	if (await more.count()) await more.click();
}
