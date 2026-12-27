import type { Lang } from './i18n/index.svelte.ts';

/** Cloudflare's bot check, for the forms. It only shows itself when it needs the person to tick a box. */
interface Turnstile {
	render(el: HTMLElement, options: Record<string, unknown>): string;
	reset(id: string): void;
	remove(id: string): void;
}

/** A token for one try, or why there is none. `bot_box`: the box is showing and not ticked yet. */
export type PersonResult =
	{ token: string; problem?: undefined } | { token?: undefined; problem: 'bot_box' | 'bot_check' | 'offline' };

export interface PersonCheck {
	token(): Promise<PersonResult>;
	/** Gets a new token, once the last one is used. */
	renew(): void;
	remove(): void;
}

// Cloudflare asks for this exact address, never a copy.
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const WAIT_MS = 20_000;

let loading: Promise<Turnstile> | undefined;

function load(): Promise<Turnstile> {
	loading ??= new Promise<Turnstile>((resolve, reject) => {
		const script = document.createElement('script');
		script.src = SCRIPT;
		script.onload = () => {
			const { turnstile } = window as unknown as { turnstile?: Turnstile };
			if (turnstile) resolve(turnstile);
			else reject(new Error('no turnstile'));
		};
		script.onerror = () => {
			script.remove();
			reject(new Error('turnstile did not load'));
		};
		document.head.append(script);
	}).catch((e) => {
		loading = undefined; // so the next try loads it again
		throw e;
	});
	return loading;
}

export function checkPerson(el: HTMLElement, lang: Lang): PersonCheck {
	let api: Turnstile | undefined;
	let id: string | undefined;
	let starting = false;
	let removed = false;
	/** What we know so far; null while Cloudflare is still deciding. */
	let result: PersonResult | null = null;
	let waiting: ((r: PersonResult) => void) | null = null;

	const settle = (r: PersonResult) => {
		result = r;
		waiting?.(r);
		waiting = null;
	};
	const refused = (): PersonResult => ({ problem: navigator.onLine === false ? 'offline' : 'bot_check' });

	async function start() {
		result = null;
		if (id !== undefined) return api!.reset(id);
		if (starting) return;
		starting = true;
		try {
			api = await load();
			if (removed) return;
			id = api.render(el, {
				sitekey: __TURNSTILE_SITE_KEY__,
				action: 'send',
				language: lang,
				theme: 'light',
				appearance: 'interaction-only',
				// The normal size is 300px wide, too much for the smallest phones.
				size: el.parentElement!.clientWidth < 300 ? 'compact' : 'flexible',
				'response-field': false,
				callback: (token: string) => settle({ token }),
				'before-interactive-callback': () => settle({ problem: 'bot_box' }),
				'after-interactive-callback': () => (result = null), // ticked: the token is on its way
				'expired-callback': () => (result = null), // it gets a new one by itself
				'error-callback': () => {
					settle(refused());
					return true;
				}
			});
		} catch {
			settle(refused());
		} finally {
			starting = false;
		}
	}
	void start();

	return {
		token() {
			// A refusal may be old news: ask again. The box keeps waiting for its tick.
			if (result?.problem && result.problem !== 'bot_box') void start();
			if (result) return Promise.resolve(result);
			return new Promise((resolve) => {
				const timer = setTimeout(() => settle(refused()), WAIT_MS);
				waiting = (r) => {
					clearTimeout(timer);
					resolve(r);
				};
			});
		},
		renew: () => void start(),
		remove() {
			removed = true;
			if (id !== undefined) api!.remove(id);
			id = undefined;
		}
	};
}
