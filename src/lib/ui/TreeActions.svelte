<script lang="ts">
	import type { Feature, Point } from 'geojson';
	import { tick } from 'svelte';
	import { i18n, t } from '../i18n/index.svelte.ts';
	import type { EnrichedProps } from '../map/enrich.ts';
	import { sendItem, type TreeReportType } from '../submissions.ts';
	import FruitPicker from './FruitPicker.svelte';
	import SendForm from './SendForm.svelte';
	import Stars, { starAt } from './kit/Stars.svelte';

	/** What someone standing at the tree can tell us. */
	let {
		tree,
		open = $bindable(false),
		reviewing = $bindable(false)
	}: {
		tree: Feature<Point, EnrichedProps>;
		/** A form is showing. */
		open?: boolean;
		/** That form is a review. */
		reviewing?: boolean;
	} = $props();

	const REPORTS: TreeReportType[] = ['ripe', 'picked'];
	const PROBLEMS: TreeReportType[] = ['gone', 'wrong_species', 'not_public'];
	/** The rarer reports are showing. */
	let more = $state(false);
	/** Stars coloured in under the mouse. */
	let hovered = $state(0);
	let stars = $state<HTMLElement>()!;

	let writing = $state<TreeReportType | 'tree_review' | null>(null);
	let rating = $state(0);
	/** The fruit it really is, when the map has it wrong. */
	let actual = $state('');
	let sending = $state(false);
	let box: HTMLDivElement;
	$effect.pre(() => {
		open = writing !== null;
		reviewing = writing === 'tree_review';
	});

	/** Back to the buttons, with focus on the one that opened the form. Not while sending: it may still fail. */
	export async function back() {
		if (sending) return;
		const used = writing;
		writing = null;
		await tick();
		const button = used === 'tree_review' ? 'rate' : `report-${used}`;
		box.querySelector<HTMLElement>(`[data-testid=${button}]`)?.focus();
	}

	/** Starts a review with this many stars; 0 leaves the rating to be chosen. */
	function rate(n: number) {
		rating = n;
		writing = 'tree_review';
	}

	const about = $derived({ tree_id: tree.properties.id, species: tree.properties.species });
</script>

{#snippet reports(types: TreeReportType[])}
	{#each types as type (type)}
		<button
			type="button"
			data-testid="report-{type}"
			onclick={() => {
				actual = '';
				writing = type;
			}}>{t(`report.${type}`)}</button
		>
	{/each}
{/snippet}

<div bind:this={box}>
	{#if writing === 'tree_review'}
		<SendForm
			rating={{ label: t('review.rating'), start: rating }}
			noteLabel={t('review.note')}
			thanks={t('send.thanks_map')}
			send={({ note, stars, token }) =>
				sendItem({ type: 'tree_review', ...about, rating: stars, note }, token, i18n.lang)}
			onBack={back}
			bind:sending
		/>
	{:else if writing}
		{@const type = writing}
		<SendForm
			title={t(`report.${type}`)}
			noteLabel={t('report.note')}
			thanks={t('send.thanks_map')}
			send={({ note, token }) =>
				sendItem({ type, ...about, actual_species: actual || undefined, note }, token, i18n.lang)}
			onBack={back}
			bind:sending
		>
			{#if type === 'wrong_species'}<FruitPicker bind:value={actual} except={about.species} />{/if}
		</SendForm>
	{:else}
		<!-- One button: the star that's tapped is the rating the review starts with. -->
		<button
			class="rate"
			type="button"
			data-testid="rate"
			onclick={(e) => {
				// Enter and screen readers click without a place: no rating yet.
				const tapped = e.detail > 0 && stars.contains(e.target as Node);
				hovered = 0;
				rate(tapped ? starAt(e.clientX, stars) : 0);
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
		<h3>{t('report.title')}</h3>
		<div class="reports">
			{@render reports(REPORTS)}
			{#if more}{@render reports(PROBLEMS)}
			{:else}
				<button
					class="more"
					type="button"
					data-testid="report-more"
					onclick={async () => {
						more = true;
						await tick();
						box.querySelector<HTMLElement>('[data-testid=report-gone]')?.focus();
					}}>{t('report.more')}</button
				>
			{/if}
		</div>
	{/if}
</div>

<style>
	h3 {
		margin: 22px 0 8px;
		font-family: var(--font-hand);
		font-weight: 400;
		font-size: 1.1rem;
	}
	.reports {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}
	.reports button {
		min-height: 44px;
		padding: 4px 10px;
		border: 1.5px solid var(--pencil);
		border-radius: 12px 14px 12px 13px;
		background: none;
		color: var(--ink);
		font-family: var(--font-hand);
		font-size: 1.05rem;
	}
	/* An odd one out takes the whole row. */
	.reports button:last-child {
		grid-column: 1 / -1;
	}
	.reports .more {
		border-color: transparent;
		text-decoration: underline;
		text-underline-offset: 4px;
	}
	.rate {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		margin-top: 14px;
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
	.reports button:active {
		background: var(--wash);
	}
</style>
