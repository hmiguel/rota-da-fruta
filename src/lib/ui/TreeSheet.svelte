<script lang="ts">
	import type { Feature, Point } from 'geojson';
	import FruitArt from '../art/FruitArt.svelte';
	import { i18n, ratingText, speciesName, speciesNote, t, tn } from '../i18n/index.svelte.ts';
	import type { EnrichedProps } from '../map/enrich.ts';
	import { speciesById } from '../species.ts';
	import { onMount } from 'svelte';
	import { app, topLayer } from '../state.svelte.ts';
	import { regionOf } from '../geo.ts';
	import { canSend, loadReviews, type TreeRatings } from '../submissions.ts';
	import MonthsBar from './MonthsBar.svelte';
	import ShareTree from './ShareTree.svelte';
	import TreeActions from './TreeActions.svelte';
	import TreeReviews from './TreeReviews.svelte';
	import IconButton from './kit/IconButton.svelte';
	import Ago from './kit/Ago.svelte';
	import Icon from './kit/Icon.svelte';
	import Stars from './kit/Stars.svelte';

	let {
		tree,
		month,
		now,
		onClose
	}: { tree: Feature<Point, EnrichedProps>; month: number; now: Date; onClose: () => void } = $props();

	const sp = $derived(speciesById(tree.properties.species)!);
	const [lng, lat] = $derived(tree.geometry.coordinates);
	/** Where a swipe down to close began; null when the finger is scrolling the sheet back up. */
	let startY: number | null = null;
	let sheet: HTMLDivElement;
	/** A form is showing: closing the sheet by accident would lose what was written. */
	let writing = $state(false);
	let actions = $state<TreeActions>();
	/** The form is a review: it opens in place, under the tree's details. */
	let reviewing = $state(false);
	/** On a phone the card opens at half height, so the tree stays in sight, and grows once it's used. */
	let tall = $state(false);

	const treeId = $derived(tree.properties.id);
	/** Null while loading, or if it fails. */
	let ratings = $state<TreeRatings | null>(null);
	let failed = $state(false);
	/** Goes up to ask again. */
	let attempt = $state(0);
	$effect.pre(() => {
		void treeId;
		ratings = null;
		failed = false;
		tall = false;
		sheet?.scrollTo(0, 0);
	});
	$effect.pre(() => {
		if (writing) tall = true;
	});
	// Again after a form closes, so a rating just sent shows.
	$effect(() => {
		if (!canSend || writing) return;
		void attempt;
		const id = treeId;
		let late = false;
		failed = false;
		// Phones lose a request now and then: ask twice before saying so.
		loadReviews(id)
			.catch(async () => {
				await new Promise((done) => setTimeout(done, 1500));
				if (!late) return loadReviews(id);
			})
			.then(
				(r) => {
					if (!late && r) ratings = r;
				},
				() => {
					if (!late) failed = true;
				}
			);
		return () => (late = true);
	});

	// Move focus into the sheet so screen readers announce it, and give it back on close.
	onMount(() => {
		const opener = document.activeElement as HTMLElement | null;
		sheet.focus();
		return () => opener?.focus?.();
	});

	function onKey(e: KeyboardEvent) {
		// A dialog on top takes Escape first.
		if (e.key !== 'Escape' || e.defaultPrevented || topLayer()) return;
		if (writing) void actions?.back();
		else onClose();
	}
</script>

<svelte:window onkeydown={onKey} />

<div
	class="sheet"
	class:tall
	role="dialog"
	aria-modal="false"
	aria-labelledby="tree-title"
	data-testid="tree-sheet"
	tabindex="-1"
	bind:this={sheet}
	onscroll={() => {
		if (sheet.scrollTop > 8) tall = true;
	}}
	ontouchstart={(e) => (startY = sheet.scrollTop > 0 ? null : e.touches[0].clientY)}
	ontouchend={(e) => {
		if (!writing && startY !== null && e.changedTouches[0].clientY - startY > 80) onClose();
		startY = null;
	}}
>
	<span class="grip" aria-hidden="true"></span>
	<span class="close"
		><IconButton icon="close" label={t('panel.close')} data-testid="panel-close" onclick={onClose} /></span
	>
	{#if tree.properties.warning && tree.properties.warnedAt}
		{@const at = tree.properties.warnedAt}
		<p class="warning" data-testid="warning">
			<Icon name="info" size={22} />
			<span>{t(`warning.${tree.properties.warning}`)}</span>
			<Ago {at} {now} />
		</p>
	{/if}
	<div class="plate">
		<FruitArt species={sp} size={104} eager />
		<div class="who">
			<h2 id="tree-title">{speciesName(sp)}</h2>
			<p class="sci" lang="la" data-testid="latin">{sp.match[0].replace(/^./, (c) => c.toUpperCase())}</p>
			<!-- "Ripe" next to "no longer here" would contradict itself. -->
			{#if !tree.properties.warning}
				<p class="tag" data-testid="status" class:on={tree.properties.pickable}>
					{t(`status.${tree.properties.status}`)}
				</p>
			{/if}
			{#if canSend}
				<!-- Keeps its room while loading, so nothing below moves under a finger. -->
				<p class="average">
					{#if ratings?.rating}
						{@const { average, count } = ratings.rating}
						<Icon name="star" size={18} />
						<span class="sr-only">{t('review.average', { rating: ratingText(average) })}</span>
						<span data-testid="average"
							>{average.toLocaleString(i18n.lang === 'en' ? 'en-GB' : 'pt-PT')} ({tn('review.count', count)})</span
						>
					{/if}
				</p>
			{/if}
		</div>
	</div>

	{#if !writing || reviewing}
		{#if tree.properties.address || tree.properties.parish}
			<p class="place">{[tree.properties.address, tree.properties.parish].filter(Boolean).join(', ')}</p>
		{/if}
		<div class="go">
			<a
				class="btn"
				data-testid="directions"
				href="https://www.google.com/maps/dir/?api=1&destination={lat},{lng}"
				target="_blank"
				rel="noopener"
				>{t('sheet.directions')}<Icon name="external" size={16} /><span class="sr-only"
					>{t('sheet.directions_out')}</span
				></a
			>
			<ShareTree id={treeId} title={[speciesName(sp), tree.properties.address].filter(Boolean).join(', ')} />
		</div>

		<h3>{t('sheet.months')} <span>({t('app.estimate').toLowerCase()})</span></h3>
		<MonthsBar species={sp} {month} labels region={regionOf(tree.geometry.coordinates)} />
		<p class="note">
			{t(`tier.${sp.tier}`)}. {speciesNote(sp)}
		</p>
		<p class="wash" data-testid="wash">{t('sheet.wash')}</p>
		<p class="rules">
			{t('sheet.rules')}
			<button
				type="button"
				data-testid="rules"
				onclick={() => {
					app.menuAt = 'etiquette';
					app.menuOpen = true;
				}}>{t('sheet.rules_more')}</button
			>
		</p>
		{#if canSend}<h3 class="visits">{t('review.title')}</h3>{/if}
	{/if}
	{#if canSend}
		{#key tree.properties.id}
			<TreeActions {tree} bind:open={writing} bind:reviewing bind:this={actions} />
			<div hidden={writing}>
				{#if ratings}
					<TreeReviews entries={ratings.entries} species={sp} region={regionOf(tree.geometry.coordinates)} {now} />
				{:else if failed}
					<p class="failed" role="status">
						{t('review.load_error')}
						<button class="btn" type="button" data-testid="reviews-retry" onclick={() => attempt++}
							>{t('review.retry')}</button
						>
					</p>
				{/if}
			</div>
		{/key}
	{/if}
</div>

<style>
	.sheet {
		position: absolute;
		z-index: 4;
		left: 0;
		right: 0;
		bottom: 0;
		max-height: 50dvh;
		overflow-y: auto;
		padding: 18px 18px max(18px, env(safe-area-inset-bottom));
		background: var(--sheet);
		border-top: 1.5px solid var(--ink);
		border-radius: 14px 16px 0 0;
		box-shadow: 0 -6px 18px rgb(58 50 38 / 0.16);
	}
	.sheet.tall {
		max-height: 82dvh;
	}
	@media (prefers-reduced-motion: no-preference) {
		.sheet {
			transition: max-height 0.2s ease-out;
		}
	}
	.grip {
		position: absolute;
		top: 6px;
		left: 50%;
		width: 42px;
		height: 4px;
		margin-left: -21px;
		border-radius: 2px;
		background: var(--rule);
	}
	.sheet:focus {
		outline: none;
	}
	/* Stays in reach while the card scrolls. */
	.close {
		position: sticky;
		z-index: 1;
		top: 0;
		float: right;
		margin: -12px -12px 0 0;
		border-radius: 50%;
		background: var(--sheet);
	}
	/* Stays put while the card scrolls, beside the close button. */
	.warning {
		position: sticky;
		z-index: 1;
		top: 0;
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 0 40px 12px 0;
		padding: 8px 12px;
		background: #f6e3b4;
		border: 1.5px solid var(--ink);
		border-radius: 10px 13px 11px 14px;
		font-size: 0.9rem;
		line-height: 1.3;
	}
	.warning :global(time) {
		margin-left: auto;
		color: var(--pencil);
		font-size: 0.85rem;
		white-space: nowrap;
	}
	.plate {
		display: flex;
		gap: 14px;
		align-items: center;
	}
	.average {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 24px;
		margin: 6px 0 0;
		font-size: 0.95rem;
	}
	.average :global(path) {
		fill: #e3ac3f;
	}
	h2 {
		margin: 0;
		font-family: var(--font-hand);
		font-weight: 700;
		font-size: 2rem;
		line-height: 1.1;
	}
	.sci {
		margin: 0;
		font-style: italic;
		color: var(--pencil);
	}
	.tag {
		position: relative;
		display: inline-block;
		margin: 6px 0 0;
		padding: 2px 12px 2px 22px;
		background: var(--tag);
		border-radius: 3px 10px 10px 3px;
		font-size: 0.85rem;
	}
	.tag::before {
		content: '';
		position: absolute;
		left: 8px;
		top: 50%;
		width: 6px;
		height: 6px;
		margin-top: -3px;
		border-radius: 50%;
		background: var(--sheet);
		box-shadow: inset 0 0 0 1px var(--pencil);
	}
	.tag.on {
		background: var(--wash);
	}
	h3 {
		margin: 18px 0 8px;
		font-family: var(--font-hand);
		font-weight: 400;
		font-size: 1.1rem;
	}
	h3 span {
		color: var(--pencil);
		font-size: 0.95rem;
	}
	.failed {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 10px;
		margin: 14px 0 0;
		color: var(--pencil);
	}
	.visits {
		margin: 24px 0 0;
		padding-top: 16px;
		border-top: 1px solid var(--rule);
		font-size: 1.3rem;
		font-weight: 700;
	}
	.note {
		margin: 14px 0 0;
	}
	.place {
		margin: 8px 0 6px;
	}
	.wash {
		margin: 10px 0 0;
		font-weight: 600;
	}
	.rules {
		margin: 4px 0 0;
		font-size: 0.95rem;
		color: var(--pencil);
	}
	.rules button {
		min-height: 44px;
		margin: -12px 0;
		padding: 0 4px;
		border: 0;
		background: none;
		color: var(--ink);
		font: inherit;
		text-decoration: underline;
		text-underline-offset: 3px;
		cursor: pointer;
	}
	.go {
		display: flex;
		flex-wrap: wrap;
		gap: 0 6px;
	}

	@media (min-width: 768px) {
		.grip {
			display: none;
		}
		.sheet,
		.sheet.tall {
			max-height: 82dvh;
			top: 76px;
			left: auto;
			right: 16px;
			bottom: auto;
			width: 380px;
			border: 1.5px solid var(--ink);
			border-radius: 12px 16px 14px 12px;
		}
	}
</style>
