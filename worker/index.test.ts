import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../api/handler.ts';
import worker, { type WorkerEnv } from './index.ts';

const settings: Env = {
	SUPABASE_URL: 'https://db.test',
	SUPABASE_PUBLISHABLE_KEY: 'public',
	SUPABASE_SECRET_KEY: 'secret',
	TURNSTILE_SECRET_KEY: 'bot-secret'
};
const page = new Response('a page');
const env = (over: Partial<Env> = {}): WorkerEnv => ({
	...settings,
	...over,
	ASSETS: { fetch: async () => page }
});
const ctx = () => {
	const later: Promise<unknown>[] = [];
	return { later, waitUntil: (p: Promise<unknown>) => void later.push(p) };
};

afterEach(() => vi.unstubAllGlobals());

describe('the Worker', () => {
	it('answers /api and keeps good answers in the cache', async () => {
		const put = vi.fn(async () => {});
		vi.stubGlobal('caches', { default: { match: async () => undefined, put, delete: async () => true } });
		vi.stubGlobal('fetch', async () => new Response('[]'));
		const c = ctx();
		const res = await worker.fetch(new Request('https://site.test/api/reports'), env(), c);
		expect(await res.json()).toEqual({ latest: [], hidden: [] });
		await Promise.all(c.later);
		expect(put).toHaveBeenCalledOnce();
	});

	it('leaves everything else to the static site', async () => {
		for (const path of ['/', '/fruta/figo', '/apicultura', '/nada'])
			expect(await worker.fetch(new Request(`https://site.test${path}`), env(), ctx())).toBe(page);
	});
});

describe('the review board', () => {
	it('syncs on the timer, and does nothing until it is set up', async () => {
		const asked = vi.fn();
		vi.stubGlobal('fetch', asked);
		await worker.scheduled({}, env());
		expect(asked).not.toHaveBeenCalled();
		await expect(worker.scheduled({}, { ...env(), JIRA_TOKEN: 'x' })).rejects.toThrow('missing settings');
	});
});

describe('wrangler.jsonc', () => {
	const text = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
	const config = JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''));

	it('runs the Worker only for the API', () => {
		expect(config.assets).toMatchObject({ directory: './build', run_worker_first: ['/api/*'] });
	});

	it('gives previews no settings, so they never reach the real database', () => {
		expect(config.previews).toEqual({});
	});

	it('serves the real domain, and previews never do', () => {
		expect(config.routes).toEqual([{ pattern: 'rotadafruta.org', custom_domain: true }]);
		expect(config.previews).not.toHaveProperty('routes');
	});

	it('runs the review board job every 15 minutes', () => {
		expect(config.triggers).toEqual({ crons: ['*/15 * * * *'] });
	});

	it('keeps settings made in the dashboard when it deploys', () => {
		expect(config.keep_vars).toBe(true);
	});

	it('never has "not found" answers kept for long: Workers applies these rules to them too', () => {
		const headers = readFileSync(new URL('../static/_headers', import.meta.url), 'utf8');
		expect(headers).toContain('nosniff');
		expect(headers).not.toMatch(/^\s*Cache-Control/im);
	});

	it('never precaches _headers, which Cloudflare does not serve', () => {
		const sw = readFileSync(new URL('../src/service-worker.ts', import.meta.url), 'utf8');
		expect(sw).toContain("f !== '/_headers'");
	});

	it('holds no settings: the repository is public', () => {
		expect(config).not.toHaveProperty('vars');
		expect(text).not.toMatch(/supabase\.co|sb_|0x4/);
	});

	it("doesn't log visits, which would keep visitors' addresses", () => {
		expect(config.observability).toEqual({ enabled: true, logs: { enabled: true, invocation_logs: false } });
	});
});
