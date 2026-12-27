<script lang="ts">
	import type { Feature, FeatureCollection, Point } from 'geojson';
	import { onMount } from 'svelte';
	import {
		filtersFromQuery,
		matchesFilter,
		readHidden,
		readSaved,
		summarize,
		withFilters,
		writeSaved
	} from '$lib/filters.ts';
	import { START_BBOX, regionOfBBox, type BBox } from '$lib/geo.ts';
	import { i18n, t } from '$lib/i18n/index.svelte.ts';
	import { enrich, type EnrichedFC, type EnrichedProps } from '$lib/map/enrich.ts';
	import MapView from '$lib/map/MapView.svelte';
	import { lisbonMonth } from '$lib/season.ts';
	import { app, shown } from '$lib/state.svelte.ts';
	import { canSend, loadReports, type TreeReports } from '$lib/submissions.ts';
	import type { TreeProps } from '$lib/types.ts';
	import { treeFromQuery, withTree } from '$lib/tree-link.ts';
	import { unpackTrees, type PackedTrees } from '$lib/trees-format.ts';
	import FruitChips from './FruitChips.svelte';
	import Menu from './Menu.svelte';
	import SearchBar from './SearchBar.svelte';
	import NearbySheet from './NearbySheet.svelte';
	import TreeSheet from './TreeSheet.svelte';
	import Welcome from './Welcome.svelte';
	import { buildPlaces } from '$lib/places.ts';
	import { isFirstVisit, markWelcomed } from '$lib/welcome.ts';

	let now = $state(new Date());
	const month = $derived(lisbonMonth(now));

	/** Approved reports from the community; null until they arrive, and the map never waits for them. */
	let reports = $state.raw<TreeReports | null>(null);
	let reportsAt = 0;
	const REPORTS_FRESH_MS = 60 * 60_000;

	let raw = $state.raw<FeatureCollection<Point, TreeProps> | null>(null);
	const trees: EnrichedFC | null = $derived(raw ? enrich(raw, now, reports) : null);
	let failed = $state(false);
	let bounds = $state<BBox>(START_BBOX);
	let panelHeight = $state(0);
	let here = $state<[number, number] | null>(null);
	let ready = $state(false);

	const places = $derived(raw ? buildPlaces(raw.features) : []);
	const summary = $derived(trees ? summarize(trees.features, bounds, shown()) : { visible: 0, bySpecies: [] });
	const totals = $derived.by(() => {
		const m = new Map<string, number>();
		for (const f of trees?.features ?? []) m.set(f.properties.species, (m.get(f.properties.species) ?? 0) + 1);
		return m;
	});
	const byId = $derived(
		new Map<string, Feature<Point, EnrichedProps>>(trees?.features.map((f) => [f.properties.id, f]) ?? [])
	);
	const selected = $derived(app.selectedTreeId ? byId.get(app.selectedTreeId) : undefined);

	/** Said when a link's tree, or the open one, is no longer on the map. */
	let notice = $state('');
	$effect(() => {
		if (selected) {
			notice = '';
		} else if (trees && app.selectedTreeId) {
			app.selectedTreeId = null;
			linked = null;
			notice = t('share.gone');
		}
	});
	/** The tree in the link that opened the app: the map goes there once it's known. */
	let linked = $state<string | null>(null);
	$effect(() => {
		if (!linked || selected?.properties.id !== linked) return;
		app.focus = selected.geometry.coordinates as [number, number];
		linked = null;
	});

	async function refreshReports() {
		if (!canSend) return;
		reportsAt = Date.now();
		try {
			reports = await loadReports();
			now = new Date();
		} catch {
			// Offline or the database is down: keep what we have, and try again on the next visit.
			reportsAt = 0;
		}
	}

	onMount(async () => {
		// A link (`?fruta=figo,nespera&epoca=0`) wins over what was chosen last time.
		app.filters = filtersFromQuery(location.search, i18n.lang) ?? readSaved(localStorage) ?? app.filters;
		app.hidden = readHidden(localStorage);
		linked = treeFromQuery(location.search);
		if (linked) app.selectedTreeId = linked;
		ready = true;
		app.welcomeOpen = isFirstVisit(localStorage);
		try {
			const res = await fetch('/trees.json');
			if (!res.ok) throw new Error(String(res.status));
			raw = unpackTrees((await res.json()) as PackedTrees);
		} catch {
			failed = true;
		}
		void refreshReports();
		// An installed app can stay open for days: refresh seasons and reports when it comes back into view.
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState !== 'visible') return;
			// Moving `now` redraws every tree, so only when the season or the age of a report may have changed.
			const aged = reports && Date.now() - now.getTime() > REPORTS_FRESH_MS;
			if (aged || lisbonMonth(new Date()) !== month) now = new Date();
			if (Date.now() - reportsAt > REPORTS_FRESH_MS) void refreshReports();
		});
		if (new URLSearchParams(location.search).has('e2e')) {
			(window as unknown as { __openFirstTree: () => void }).__openFirstTree = () => {
				const f = trees?.features.find((f) => matchesFilter(f.properties, shown()));
				if (f) app.selectedTreeId = f.properties.id;
			};
		}
	});

	// Remember the filters and keep them in the address with the open tree, so a link shows the same map.
	$effect(() => {
		if (!ready) return;
		const f = app.filters;
		writeSaved(f, localStorage);
		const search = withTree(withFilters(location.search, f, i18n.lang), app.selectedTreeId);
		if (search !== location.search) history.replaceState(history.state, '', location.pathname + search + location.hash);
	});
</script>

<main style:--panel-h="{panelHeight}px">
	<h1 class="sr-only">{t('app.title')}</h1>
	<a class="skip" href="#fruit-search">{t('nav.skip')}</a>
	{#if trees}
		<MapView {trees} filters={shown()} onBounds={(b) => (bounds = b)} onLocate={(p) => (here = p)} />
	{/if}
	<div class="top">
		<SearchBar {now} {totals} {places} region={regionOfBBox(bounds)} />
		{#if trees && !app.searchOpen}
			<FruitChips counts={summary.bySpecies} />
		{/if}
	</div>
	<NearbySheet
		bind:height={panelHeight}
		trees={trees?.features ?? []}
		{bounds}
		{here}
		visible={summary.visible}
		status={trees ? null : failed ? t('app.load_error') : t('app.loading')}
	/>
	<p class="notice" class:shown={notice} role="status" data-testid="notice">{notice}</p>
	{#if selected}
		<TreeSheet tree={selected} {month} {now} onClose={() => (app.selectedTreeId = null)} />
	{/if}
	{#if app.menuOpen}
		<Menu onClose={() => (app.menuOpen = false)} />
	{/if}
	{#if app.welcomeOpen}
		<Welcome
			onClose={() => {
				markWelcomed(localStorage);
				app.welcomeOpen = false;
			}}
		/>
	{/if}
</main>

<style>
	main {
		position: fixed;
		inset: 0;
		overflow: hidden;
	}
	.top {
		position: absolute;
		z-index: 3;
		top: 0;
		left: 0;
		right: 0;
		padding: max(10px, env(safe-area-inset-top)) 12px 0;
		pointer-events: none;
	}
	@media (min-width: 768px) {
		.top {
			padding: 16px 16px 0;
		}
		.top > :global(.bar),
		.top > :global(.results) {
			max-width: 390px;
		}
	}
	.notice {
		position: absolute;
		z-index: 2;
		top: calc(max(10px, env(safe-area-inset-top)) + 124px);
		left: 12px;
		margin: 0;
		max-width: calc(100% - 24px);
		box-sizing: border-box;
		pointer-events: none;
	}
	.notice.shown {
		padding: 10px 14px;
		background: var(--sheet);
		border: 1.5px solid var(--ink);
		border-radius: 12px 14px 12px 16px;
	}
	.skip {
		position: absolute;
		left: 8px;
		top: -60px;
		z-index: 20;
		padding: 10px 14px;
		background: var(--sheet);
		border: 1.5px solid var(--ink);
		border-radius: 8px;
		color: var(--ink);
	}
	.skip:focus {
		top: 8px;
	}
</style>
