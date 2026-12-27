import type { Lang } from './i18n/index.svelte.ts';
import type { Report } from './types.ts';

/** What people send from the site, through our API (docs/openapi.yml). Someone approves it before it shows. */
export type TreeReportType = 'ripe' | 'picked' | 'gone' | 'wrong_species' | 'not_public';
export type FeedbackType = 'idea' | 'problem' | 'other';
export type NewItem =
	/** `actual_species` only goes with `wrong_species`. */
	| { type: TreeReportType; tree_id: string; species: string; actual_species?: string; note?: string }
	| { type: 'tree_review'; tree_id: string; species: string; rating: number; note?: string }
	| { type: FeedbackType; note: string };

export type SendResult =
	'sent' | 'offline' | 'sender_limit' | 'daily_limit' | 'backlog_limit' | 'bot_check' | 'already_rated' | 'failed';

/** Approved reports: the newest condition of each tree, and the trees to leave off the map. */
/** An approved problem with a tree. The trees are the councils' own data, so they stay on the map. */
export interface Warning {
	kind: 'gone' | 'wrong_species' | 'not_public';
	/** ISO timestamp. */
	at: string;
}

export interface TreeReports {
	latest: Map<string, Report>;
	warnings: Map<string, Warning>;
}

export interface Entry {
	id: string;
	type: 'tree_review' | TreeReportType;
	/** 0.5 to 5, in halves; null for reports. */
	rating: number | null;
	note: string | null;
	/** ISO timestamp. */
	at: string;
}

export interface TreeRatings {
	/** Every rating, with or without a note; null when there are none. */
	rating: { average: number; count: number } | null;
	/** Approved reports and written reviews, newest first. */
	entries: Entry[];
}

/** The form waits this long: more than the API's own two waits together, so we don't miss its answer. */
const TIMEOUT_MS = 20_000;

/** False when the site is built without its bot check: then nothing can be sent or loaded. */
export const canSend = __TURNSTILE_SITE_KEY__ !== '';

const REFUSALS = ['sender_limit', 'daily_limit', 'backlog_limit', 'bot_check', 'already_rated'] as const;

/** `token` comes from the bot check (turnstile.ts) and works once. */
export async function sendItem(item: NewItem, token: string, lang: Lang, fetchFn = fetch): Promise<SendResult> {
	const note = item.note?.trim() || undefined;
	try {
		const res = await fetchFn('/api/submissions', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ ...item, note, lang, token }),
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		if (res.ok) return 'sent';
		const { error } = (await res.json()) as { error?: string };
		return REFUSALS.find((r) => r === error) ?? 'failed';
	} catch {
		return navigator.onLine === false ? 'offline' : 'failed';
	}
}

async function load<T>(path: string, fetchFn: typeof fetch): Promise<T> {
	// Going back to a page or restoring a tab would otherwise reuse a saved answer, even one from before an update.
	const res = await fetchFn(path, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!res.ok) throw new Error(String(res.status));
	return (await res.json()) as T;
}

export async function loadReports(fetchFn = fetch): Promise<TreeReports> {
	type Of<T> = ({ tree_id: string } & T)[];
	const { latest, warnings } = await load<{ latest: Of<Report>; warnings: Of<Warning> }>('/api/reports', fetchFn);
	const byTree = <T>(list: Of<T>) => new Map(list.map(({ tree_id, ...r }) => [tree_id, r as T]));
	return { latest: byTree(latest), warnings: byTree(warnings) };
}

export const loadReviews = (treeId: string, fetchFn = fetch) =>
	load<TreeRatings>(`/api/reviews?tree_id=${encodeURIComponent(treeId)}`, fetchFn);
