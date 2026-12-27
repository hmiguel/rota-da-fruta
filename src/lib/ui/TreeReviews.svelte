<script lang="ts">
	import { ratingText, t } from '../i18n/index.svelte.ts';
	import type { Entry } from '../submissions.ts';
	import { harvestYear } from '../season.ts';
	import type { Region, Species } from '../types.ts';
	import Ago from './kit/Ago.svelte';
	import Icon from './kit/Icon.svelte';
	import Stars from './kit/Stars.svelte';

	/** Approved reports and written reviews of one tree in one list, newest first. */
	let { entries, species, region, now }: { entries: Entry[]; species: Species; region: Region; now: Date } = $props();

	/** "Ripe" from last year says nothing about today, so earlier harvests stay folded away. */
	const current = (e: Entry) => harvestYear(species, new Date(e.at), region) >= harvestYear(species, now, region);
	const fresh = $derived(entries.filter(current));
	const older = $derived(entries.filter((e) => !current(e)));
</script>

{#snippet items(list: Entry[], testid: string)}
	<ul data-testid={testid}>
		{#each list as e (e.id)}
			<li>
				<!-- Everyone is anonymous until there are accounts. -->
				<span class="avatar" data-testid="avatar"><Icon name="person" size={20} /></span>
				<div class="entry">
					<p class="head">
						<strong>{t('review.anonymous')}</strong>
						<span class="ago"><Ago at={e.at} {now} /></span>
					</p>
					{#if e.type !== 'tree_review'}<span class="tag" class:on={e.type === 'ripe'}
							>{t(e.type === 'ripe' || e.type === 'picked' ? `status.${e.type}` : `report.${e.type}`)}</span
						>
					{:else if e.rating !== null}<span class="stars" role="img" aria-label={ratingText(e.rating)}
							><Stars value={e.rating} size={18} /></span
						>{/if}
					{#if e.note}<p class="note">“{e.note.trim()}”</p>{/if}
				</div>
			</li>
		{/each}
	</ul>
{/snippet}

{#if fresh.length}{@render items(fresh, 'reviews')}
{:else}<p class="none" data-testid="no-reviews">{t('review.none')}</p>{/if}
{#if older.length}
	<details>
		<summary>{t('review.older', { n: older.length })}</summary>
		{@render items(older, 'older-reviews')}
	</details>
{/if}

<style>
	ul {
		list-style: none;
		margin: 14px 0 0;
		padding: 0;
	}
	li {
		display: flex;
		gap: 10px;
		padding: 12px 0;
		border-top: 1px solid var(--rule);
	}
	p {
		margin: 0;
	}
	.avatar {
		display: grid;
		flex: none;
		place-items: center;
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: var(--paper);
		color: var(--pencil);
	}
	.entry {
		flex: 1;
		min-width: 0;
	}
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 2px;
		font-size: 0.95rem;
	}
	.stars {
		display: inline-flex;
	}
	.ago,
	.none {
		font-size: 0.9rem;
		color: var(--pencil);
	}
	summary {
		display: flex;
		align-items: center;
		min-height: 44px;
		border-top: 1px solid var(--rule);
		color: var(--pencil);
		text-decoration: underline;
		text-underline-offset: 3px;
		cursor: pointer;
	}
	details ul {
		margin: 0;
	}
	.none {
		margin: 14px 0;
	}
	.tag {
		display: inline-block;
		padding: 1px 12px;
		border-radius: 3px 10px 10px 3px;
		background: var(--tag);
		font-size: 0.85rem;
	}
	.tag.on {
		background: var(--wash);
	}
	.note {
		margin-top: 4px;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
</style>
