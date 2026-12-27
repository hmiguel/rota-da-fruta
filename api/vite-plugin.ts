import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { handle, type Env } from './handler.ts';

/** Serves the API in `npm run dev` and `npm run preview`, where there are no Cloudflare functions. */
export function localApi(env: Partial<Env>): Plugin {
	async function answer(req: IncomingMessage & { originalUrl?: string }, res: ServerResponse) {
		const chunks: Buffer[] = [];
		for await (const chunk of req) chunks.push(chunk as Buffer);
		const headers = new Headers();
		for (const [name, value] of Object.entries(req.headers)) if (value) headers.set(name, String(value));
		// Cloudflare sets this one; here it's whoever is connected.
		headers.set('CF-Connecting-IP', req.socket.remoteAddress ?? '');
		const request = new Request(`http://${req.headers.host}${req.originalUrl ?? req.url}`, {
			method: req.method,
			headers,
			body: chunks.length ? Buffer.concat(chunks) : undefined
		});
		const response = await handle(request, env as Env);
		res.writeHead(response.status, Object.fromEntries(response.headers));
		res.end(Buffer.from(await response.arrayBuffer()));
	}
	return {
		name: 'local-api',
		configureServer: (server) =>
			void server.middlewares.use('/api', (req, res) => void answer(req, res).catch(() => res.destroy())),
		configurePreviewServer: (server) =>
			void server.middlewares.use('/api', (req, res) => void answer(req, res).catch(() => res.destroy()))
	};
}
