<script lang="ts">
	import { i18n, t } from '../i18n/index.svelte.ts';
	import { absoluteUrl } from '../site.ts';
	import { treePath } from '../tree-link.ts';
	import Icon from './kit/Icon.svelte';

	/** Shares a direct link to one tree. */
	let { id, title }: { id: string; title: string } = $props();

	const url = $derived(absoluteUrl(treePath(id, i18n.lang)));
	let result = $state<'copied' | 'failed' | null>(null);
	$effect.pre(() => {
		void id;
		result = null;
	});

	async function share() {
		result = null;
		// Phones have a share menu people know. On a computer, copying is quicker.
		if (navigator.share && matchMedia('(pointer: coarse)').matches) {
			try {
				return await navigator.share({ title, url });
			} catch (e) {
				if ((e as Error).name === 'AbortError') return;
			}
		}
		try {
			await navigator.clipboard.writeText(url);
			result = 'copied';
		} catch {
			result = 'failed';
		}
	}
</script>

<button type="button" data-testid="share" onclick={share}><Icon name="share" size={20} />{t('share.button')}</button>
<p role="status" data-testid="share-result">
	{#if result === 'copied'}{t('share.copied')}{:else if result}{t('share.failed')} <span>{url}</span>{/if}
</p>

<style>
	button {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 48px;
		padding: 10px;
		border: 1.5px solid var(--ink);
		border-radius: 14px 12px 16px 12px;
		background: none;
		color: var(--ink);
		font-family: var(--font-hand);
		font-size: 1.15rem;
		font-weight: 700;
		cursor: pointer;
	}
	p {
		flex-basis: 100%;
		margin: 0;
		font-size: 0.95rem;
		text-align: center;
	}
	span {
		overflow-wrap: anywhere;
		user-select: all;
	}
</style>
