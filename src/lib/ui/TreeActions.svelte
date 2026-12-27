<script lang="ts">
	import type { Feature, Point } from 'geojson';
	import { tick } from 'svelte';
	import { i18n, t } from '../i18n/index.svelte.ts';
	import type { EnrichedProps } from '../map/enrich.ts';
	import { sendItem, type TreeReportType } from '../submissions.ts';
	import FruitPicker from './FruitPicker.svelte';
	import SendForm from './SendForm.svelte';

	/** What someone standing at the tree can tell us. */
	let {
		tree,
		open = $bindable(false)
	}: {
		tree: Feature<Point, EnrichedProps>;
		/** A form is showing. */
		open?: boolean;
	} = $props();

	const REPORTS: TreeReportType[] = ['ripe', 'picked', 'gone', 'wrong_species', 'not_public'];

	let writing = $state<TreeReportType | 'tree_review' | null>(null);
	let rating = $state(0);
	/** The fruit it really is, when the map has it wrong. */
	let actual = $state('');
	let sending = $state(false);
	let box: HTMLDivElement;
	$effect.pre(() => {
		open = writing !== null;
	});

	/** Back to the buttons, with focus on the one that opened the form. Not while sending: it may still fail. */
	export async function back() {
		if (sending) return;
		const used = writing;
		writing = null;
		await tick();
		const button = used === 'tree_review' ? 'rate' : `report-${used}`;
		// The stars sit higher up in the sheet, outside this box.
		box.closest('[role=dialog]')?.querySelector<HTMLElement>(`[data-testid=${button}]`)?.focus();
	}

	/** Starts a review with this many stars; 0 leaves the rating to be chosen. */
	export function rate(n: number) {
		rating = n;
		writing = 'tree_review';
	}

	const about = $derived({ tree_id: tree.properties.id, species: tree.properties.species });
</script>

<div bind:this={box}>
	{#if writing === 'tree_review'}
		<SendForm
			title={t('review.open')}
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
		<h3>{t('report.title')}</h3>
		<div class="reports">
			{#each REPORTS as type (type)}
				<button
					type="button"
					data-testid="report-{type}"
					onclick={() => {
						actual = '';
						writing = type;
					}}>{t(`report.${type}`)}</button
				>
			{/each}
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
	button {
		min-height: 44px;
		padding: 4px 10px;
		border: 1.5px solid var(--pencil);
		border-radius: 12px 14px 12px 13px;
		background: none;
		color: var(--ink);
		font-family: var(--font-hand);
		font-size: 1.05rem;
	}
	/* Five in two columns: the last one takes the whole row. */
	button:last-child {
		grid-column: 1 / -1;
	}
	button:active {
		background: var(--wash);
	}
</style>
