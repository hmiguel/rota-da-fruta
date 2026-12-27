import type { Lang } from './i18n/index.svelte.ts';
import { homePath } from './site.ts';

/** `?arvore=porto:812`: the tree whose sheet is open. The same name in both languages, like `fruta`. */
const PARAM = 'arvore';
/** Colons are fine in a query, and tree ids have them. */
const encode = (id: string) => encodeURIComponent(id).replaceAll('%3A', ':');

export function treeFromQuery(search: string): string | null {
	const id = new URLSearchParams(search).get(PARAM);
	return id && id.length <= 100 ? id : null;
}

/** Replaces the tree in `search`, keeping any other parameters. */
export function withTree(search: string, id: string | null): string {
	const parts = search
		.replace(/^\?/, '')
		.split('&')
		.filter((p) => p && !p.startsWith(`${PARAM}=`));
	if (id) parts.push(`${PARAM}=${encode(id)}`);
	return parts.length ? `?${parts.join('&')}` : '';
}

export const treePath = (id: string, lang: Lang): string => homePath(lang) + withTree('', id);
