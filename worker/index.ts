import { handle, type Env, type Extras } from '../api/handler.ts';
import { syncBoard, type BoardEnv } from './board.ts';

export interface WorkerEnv extends Env, BoardEnv {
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
	},

	/** The timer in wrangler.jsonc. An error marks the run as failed in Cloudflare. */
	async scheduled(_event: unknown, env: WorkerEnv): Promise<void> {
		await syncBoard(env);
	}
};
