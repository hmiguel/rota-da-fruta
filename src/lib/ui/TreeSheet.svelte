<script lang="ts">
	import type { Feature, Point } from 'geojson';
	import FruitArt from '../art/FruitArt.svelte';
	import { ratingText, speciesName, speciesNote, t, tn } from '../i18n/index.svelte.ts';
	import type { EnrichedProps } from '../map/enrich.ts';
	import { speciesById } from '../species.ts';
	import { onMount } from 'svelte';
	import { topLayer } from '../state.svelte.ts';
	import { regionOf } from '../geo.ts';
	import { canSend, loadReviews, type TreeRatings } from '../submissions.ts';
	import MonthsBar from './MonthsBar.svelte';
	import ShareTree from './ShareTree.svelte';
	import TreeActions from './TreeActions.svelte';
	import TreeReviews from './TreeReviews.svelte';
	import IconButton from './kit/IconButton.svelte';
	import Stars, { starAt } from './kit/Stars.svelte';

	let { tree, month, onClose }: { tree: Feature<Point, EnrichedProps>; month: number; onClose: () => void } = $props();

	const sp = $derived(speciesById(tree.properties.species)!);
	const [lng, lat] = $derived(tree.geometry.coordinates);
	/** Where a swipe down to close began; null when the finger is scrolling the sheet back up. */
	let startY: number | null = null;
	let sheet: HTMLDivElement;
	/** A form is showing: closing the sheet by accident would lose what was written. */
	let writing = $state(false);
	let actions = $state<TreeActions>();
	/** Stars coloured in under the mouse. */
	let hovered = $state(0);
	let stars = $state<HTMLElement>()!;

	const treeId = $derived(tree.properties.id);
	/** Null while loading, or if it fails: then nothing shows. */
	let ratings = $state<TreeRatings | null>(null);
	$effect.pre(() => {
		void treeId;
		ratings = null;
	});
	// Again after a form closes, so a rating just sent shows.
	$effect(() => {
		if (!canSend || writing) return;
		let late = false;
		loadReviews(treeId).then(
			(r) => {
				if (!late) ratings = r;
			},
			() => {}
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
	role="dialog"
	aria-modal="false"
	aria-labelledby="tree-title"
	data-testid="tree-sheet"
	tabindex="-1"
	bind:this={sheet}
	ontouchstart={(e) => (startY = sheet.scrollTop > 0 ? null : e.touches[0].clientY)}
	ontouchend={(e) => {
		if (!writing && startY !== null && e.changedTouches[0].clientY - startY > 80) onClose();
		startY = null;
	}}
>
	<span class="close"
		><IconButton icon="close" label={t('panel.close')} data-testid="panel-close" onclick={onClose} /></span
	>
	<div class="plate">
		<FruitArt species={sp} size={104} eager />
		<div>
			<h2 id="tree-title">{speciesName(sp)}</h2>
			<p class="sci"><i>{sp.match[0].replace(/^./, (c) => c.toUpperCase())}</i></p>
			<p class="tag" class:on={tree.properties.pickable}>
				{t(`status.${tree.properties.status}`)} · {t(`tier.${sp.tier}`)}
			</p>
		</div>
	</div>

	{#if !writing}
		{#if canSend}
			<!-- One button: the star that's tapped is the rating the review starts with. -->
			<button
				class="rate"
				type="button"
				data-testid="rate"
				onclick={(e) => {
					// Enter and screen readers click without a place: no rating yet.
					const tapped = e.detail > 0 && stars.contains(e.target as Node);
					hovered = 0;
					actions?.rate(tapped ? starAt(e.clientX, stars) : 0);
				}}
			>
				<span>{t('review.rating')}</span>
				<span
					class="stars"
					role="presentation"
					data-testid="rate-stars"
					bind:this={stars}
					onpointermove={(e) => (hovered = e.pointerType === 'mouse' ? starAt(e.clientX, stars) : 0)}
					onpointerleave={() => (hovered = 0)}><Stars value={hovered} size={34} cell={44} /></span
				>
			</button>
			<!-- Below the stars, so they don't move under a finger when this loads. -->
			{#if ratings?.rating}
				{@const { average, count } = ratings.rating}
				<p class="average" data-testid="average">
					<Stars value={Math.round(average * 2) / 2} size={18} />
					<span>{t('review.average', { rating: ratingText(average) })} ({tn('review.count', count)})</span>
				</p>
			{/if}
		{/if}
		<h3>{t('sheet.months')} <span>({t('app.estimate').toLowerCase()})</span></h3>
		<MonthsBar species={sp} {month} labels region={regionOf(tree.geometry.coordinates)} />

		<p class="note">{speciesNote(sp)}</p>
		{#if tree.properties.address || tree.properties.parish}
			<p class="place">
				{tree.properties.address ?? ''}
				{#if tree.properties.parish}<br /><span>{t('sheet.parish')}: {tree.properties.parish}</span>{/if}
			</p>
		{/if}
		<p class="etiquette">{t('sheet.etiquette')}</p>
		<div class="go">
			<a
				class="directions"
				href="https://www.google.com/maps/dir/?api=1&destination={lat},{lng}"
				target="_blank"
				rel="noopener">{t('sheet.directions')}</a
			>
			<ShareTree id={treeId} title={[speciesName(sp), tree.properties.address].filter(Boolean).join(', ')} />
		</div>
	{/if}
	{#if canSend}
		{#key tree.properties.id}
			<TreeActions {tree} bind:open={writing} bind:this={actions} />
			<div hidden={writing}><TreeReviews reviews={ratings?.reviews ?? []} /></div>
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
		max-height: 82dvh;
		overflow-y: auto;
		padding: 18px 18px max(18px, env(safe-area-inset-bottom));
		background: var(--sheet);
		border-top: 1.5px solid var(--ink);
		border-radius: 14px 16px 0 0;
		box-shadow: 0 -6px 18px rgb(58 50 38 / 0.16);
	}
	.sheet:focus {
		outline: none;
	}
	.close {
		position: absolute;
		top: 6px;
		right: 6px;
	}
	.plate {
		display: flex;
		gap: 14px;
		align-items: center;
		padding-right: 36px;
	}
	.average {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 4px 0 0;
		font-size: 0.95rem;
		color: var(--pencil);
	}
	.rate {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		margin-top: 12px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--ink);
		text-align: left;
		cursor: pointer;
		font-family: var(--font-hand);
		font-size: 1.1rem;
	}
	.stars {
		display: flex;
		height: 44px;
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
		color: var(--pencil);
	}
	.tag {
		position: relative;
		display: inline-block;
		margin: 8px 0 0;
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
	.note {
		margin: 16px 0 0;
	}
	.place {
		margin: 10px 0 0;
		font-size: 0.95rem;
	}
	.place span {
		color: var(--pencil);
	}
	.etiquette {
		margin: 16px 0;
		padding: 2px 0 2px 14px;
		border-left: 2px solid var(--ink);
		font-family: var(--font-hand);
		font-size: 1.05rem;
		line-height: 1.4;
		color: var(--pencil);
	}
	.go {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 10px;
	}
	.directions {
		flex: 1;
		padding: 10px;
		border: 1.5px solid var(--ink);
		border-radius: 12px 14px 12px 16px;
		background: var(--wash);
		color: var(--ink);
		text-align: center;
		font-family: var(--font-hand);
		font-size: 1.15rem;
		font-weight: 700;
		text-decoration: none;
	}
	@media (min-width: 768px) {
		.sheet {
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
