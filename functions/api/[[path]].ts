import { handle, type Env, type Extras } from '../../api/handler.ts';

interface Context {
	request: Request;
	env: Env;
	waitUntil(work: Promise<unknown>): void;
}

/** Only while the site is still on Cloudflare Pages: worker/index.ts replaces it. Delete once the domain has moved. */
export const onRequest = ({ request, env, waitUntil }: Context): Promise<Response> =>
	handle(request, env, {
		cache: (caches as unknown as { default: Extras['cache'] }).default,
		waitUntil: (work) => waitUntil(work)
	});
