import { handle, type Env, type Extras } from '../../api/handler.ts';

interface Context {
	request: Request;
	env: Env;
	waitUntil(work: Promise<unknown>): void;
}

/** Cloudflare Pages runs this for every address under /api. */
export const onRequest = ({ request, env, waitUntil }: Context): Promise<Response> =>
	handle(request, env, {
		cache: (caches as unknown as { default: Extras['cache'] }).default,
		waitUntil: (work) => waitUntil(work)
	});
