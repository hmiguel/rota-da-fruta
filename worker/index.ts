import { handle, type Env, type Extras } from '../api/handler.ts';

export interface WorkerEnv extends Env {
	/** The static site in build/. */
	ASSETS: { fetch(request: Request): Promise<Response> };
}

interface Context {
	waitUntil(work: Promise<unknown>): void;
}

/** What Cloudflare runs. Pages are served without it; see `run_worker_first` in wrangler.jsonc. */
export default {
	async fetch(request: Request, env: WorkerEnv, ctx: Context): Promise<Response> {
		if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
		return handle(request, env, {
			cache: (caches as unknown as { default: Extras['cache'] }).default,
			waitUntil: (work) => ctx.waitUntil(work)
		});
	}
};
