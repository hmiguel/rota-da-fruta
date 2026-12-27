<script lang="ts">
	import type { GeoJSONSource, GeolocateControl, Map as MapLibreMap, MapGeoJSONFeature } from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import { onMount } from 'svelte';
	import { PAN_BBOX, START_BBOX, inServiceArea, type BBox } from '../geo.ts';
	import { t } from '../i18n/index.svelte.ts';
	import { app } from '../state.svelte.ts';
	import { matchesFilter, type Filters } from '../filters.ts';
	import type { EnrichedFC } from './enrich.ts';
	import { keepLayer, naturePaint } from './nature-style.ts';
	import { SPECIES } from '../species.ts';

	let {
		trees,
		filters,
		onBounds,
		onLocate
	}: {
		trees: EnrichedFC;
		filters: Filters;
		onBounds: (b: BBox) => void;
		onLocate: (p: [number, number]) => void;
	} = $props();

	let container: HTMLDivElement;
	let map: MapLibreMap | undefined = $state();
	let loaded = $state(false);

	const [w, s, e, n] = PAN_BBOX;
	const [sw, ss, se, sn] = START_BBOX;

	/** Keep the service area clear of the search bar with its chips and of the bottom panel. */
	function framePadding() {
		return window.innerWidth >= 768
			? { top: 130, bottom: 110, left: 20, right: 20 }
			: { top: 130, bottom: 90, left: 10, right: 10 };
	}

	const INK = '#3a3226';
	const PAPER_SHEET = '#f7f8f0';

	/** Registers each fruit's watercolour illustration as a map icon (`fruit-<id>`). */
	async function addFruitImages(m: MapLibreMap) {
		await Promise.all(
			SPECIES.filter((sp) => sp.tier !== 'excluded').map(async (sp) => {
				const { data } = await m.loadImage(`/art/sm/${sp.id}.webp`);
				if (!m.hasImage(`fruit-${sp.id}`)) m.addImage(`fruit-${sp.id}`, data, { pixelRatio: 2 });
			})
		);
	}

	let geolocate: GeolocateControl | undefined;
	let following = false;
	/** The user took the map somewhere (search, cluster, list, drag): don't centre on them by ourselves after that. */
	let moved = false;

	/**
	 * Stop following the user's location before the map goes somewhere else. MapLibre's own
	 * release on pan can miss (it skips moves while it thinks the map is zooming), and then the
	 * next position update pulls the map back to the user. The locate button turns it on again.
	 */
	function stopFollowing() {
		moved = true;
		if (following) geolocate?.trigger();
	}

	/** Moves a tree to the part of the map the tree card leaves free. On a phone that's the top half. */
	function showTree(center: [number, number], zoom: number) {
		stopFollowing();
		map!.easeTo({
			center,
			zoom,
			padding:
				window.innerWidth >= 768
					? { top: 0, bottom: 0, left: 0, right: 400 }
					: { top: 130, bottom: Math.round(window.innerHeight / 2), left: 0, right: 0 }
		});
	}

	function emitBounds() {
		const b = map!.getBounds();
		onBounds([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
	}

	onMount(() => {
		let instance: MapLibreMap | undefined;
		let destroyed = false;
		// MapLibre needs the browser, so it loads only here (pages are prerendered on the server).
		import('maplibre-gl').then(({ default: maplibregl }) => {
			if (destroyed) return;
			const m = new maplibregl.Map({
				container,
				bounds: [sw, ss, se, sn],
				fitBoundsOptions: { padding: framePadding() },
				maxBounds: [w, s, e, n],
				attributionControl: false,
				locale: { 'GeolocateControl.FindMyLocation': t('locate') }
			});
			m.setStyle('https://tiles.openfreemap.org/styles/liberty', {
				transformStyle: (_, next) => ({
					...next,
					layers: next.layers
						.filter((layer) => keepLayer(layer.id))
						.map((layer) => {
							const paint = naturePaint(layer.id, layer.type);
							return paint && 'paint' in layer
								? ({ ...layer, paint: { ...layer.paint, ...Object.fromEntries(paint) } } as typeof layer)
								: layer;
						})
				})
			});
			m.addControl(
				new maplibregl.AttributionControl({
					compact: true,
					customAttribution:
						'© Câmara Municipal de Lisboa (CC0), Câmara Municipal de Cascais (CC BY 4.0), Câmara Municipal do Porto, Câmara Municipal de Coimbra · OpenFreeMap © OpenStreetMap'
				}),
				'bottom-left'
			);
			// Compact credits start open and cover the map on phones; fold them behind the (i).
			m.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
			geolocate = new maplibregl.GeolocateControl({
				positionOptions: { enableHighAccuracy: true },
				trackUserLocation: true,
				fitBoundsOptions: { maxZoom: 16 }
			});
			m.addControl(geolocate, 'bottom-right');
			// MapLibre names this button only after a permission check; until then screen readers would hear nothing.
			m.getContainer().querySelector('.maplibregl-ctrl-geolocate')?.setAttribute('aria-label', t('locate'));
			geolocate.on('trackuserlocationstart', () => (following = true));
			geolocate.on('trackuserlocationend', () => (following = false));
			m.on('dragstart', stopFollowing);
			geolocate.on('geolocate', (pos: GeolocationPosition) => onLocate([pos.coords.longitude, pos.coords.latitude]));

			m.on('load', async () => {
				await addFruitImages(m);
				m.addSource('trees', {
					type: 'geojson',
					data: { type: 'FeatureCollection', features: [] },
					cluster: true,
					clusterRadius: 32,
					clusterMaxZoom: 13
				});
				m.addLayer({
					id: 'clusters',
					type: 'circle',
					source: 'trees',
					filter: ['has', 'point_count'],
					paint: {
						'circle-color': PAPER_SHEET,
						'circle-radius': ['step', ['get', 'point_count'], 14, 20, 18, 100, 23],
						'circle-stroke-color': INK,
						'circle-stroke-width': 1.5
					}
				});
				m.addLayer({
					id: 'cluster-count',
					type: 'symbol',
					source: 'trees',
					filter: ['has', 'point_count'],
					layout: {
						'text-field': ['get', 'point_count_abbreviated'],
						'text-size': 13,
						'text-font': ['Noto Sans Regular']
					},
					paint: { 'text-color': INK }
				});
				m.addLayer({
					id: 'tree',
					type: 'symbol',
					source: 'trees',
					filter: ['!', ['has', 'point_count']],
					layout: {
						'icon-image': ['concat', 'fruit-', ['get', 'species']],
						'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.55, 15, 0.8, 18, 1.2],
						'icon-allow-overlap': true
					},
					paint: { 'icon-opacity': ['case', ['all', ['get', 'pickable'], ['!', ['has', 'warning']]], 1, 0.4] }
				});
				m.addLayer({
					id: 'tree-selected',
					type: 'circle',
					source: 'trees',
					filter: ['==', ['get', 'id'], ''],
					paint: {
						'circle-color': 'transparent',
						'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 15, 15, 19, 18, 28],
						'circle-stroke-color': INK,
						'circle-stroke-width': 2
					}
				});

				m.on('click', 'clusters', async (ev) => {
					const f = ev.features?.[0] as MapGeoJSONFeature | undefined;
					if (!f) return;
					const src = m.getSource('trees') as GeoJSONSource;
					const zoom = await src.getClusterExpansionZoom(f.properties.cluster_id);
					stopFollowing();
					m.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom });
				});
				m.on('click', 'tree', (ev) => {
					const f = ev.features?.[0];
					if (!f?.properties.id) return;
					app.selectedTreeId = String(f.properties.id);
					// The card would cover it.
					if (window.innerWidth < 768 && ev.point.y > window.innerHeight / 2 - 40)
						showTree((f.geometry as GeoJSON.Point).coordinates as [number, number], m.getZoom());
				});
				for (const layer of ['clusters', 'tree']) {
					m.on('mouseenter', layer, () => (m.getCanvas().style.cursor = 'pointer'));
					m.on('mouseleave', layer, () => (m.getCanvas().style.cursor = ''));
				}
				m.on('moveend', emitBounds);
				loaded = true;
				emitBounds();

				// Centre on the user only if they already granted location and are in the service area.
				navigator.permissions
					?.query({ name: 'geolocation' })
					.then((p) => {
						if (p.state !== 'granted') return;
						navigator.geolocation.getCurrentPosition((pos) => {
							// The first fix can take seconds; by then the user may have gone elsewhere.
							if (!moved && inServiceArea([pos.coords.longitude, pos.coords.latitude])) geolocate?.trigger();
						});
					})
					.catch(() => {});
			});
			m.getCanvas().setAttribute('aria-label', t('map.label'));
			if (new URLSearchParams(location.search).has('e2e')) {
				(window as unknown as { __mapCenter: () => [number, number] }).__mapCenter = () => m.getCenter().toArray();
				(window as unknown as { __treeAt: () => unknown }).__treeAt = () => {
					const tree = trees.features.find((t) => t.properties.id === app.selectedTreeId);
					return tree && !m.isMoving() ? m.project(tree.geometry.coordinates as [number, number]) : null;
				};
			}
			map = instance = m;
		});
		return () => {
			destroyed = true;
			instance?.remove();
		};
	});

	/** The open tree, only when the filters hide it: other trees must not redraw the map when opened. */
	const kept = $derived.by(() => {
		const id = app.selectedTreeId;
		const tree = id && trees.features.find((t) => t.properties.id === id);
		return tree && !matchesFilter(tree.properties, filters) ? id : null;
	});
	$effect(() => {
		if (!map || !loaded) return;
		const f = filters;
		// The open tree always shows, even when the filters would hide it.
		const features = trees.features.filter((t) => matchesFilter(t.properties, f) || t.properties.id === kept);
		(map.getSource('trees') as GeoJSONSource).setData({ type: 'FeatureCollection', features });
	});

	// A tree picked from a list: bring it into view above the tree sheet.
	$effect(() => {
		const to = app.focus;
		if (!map || !loaded || !to) return;
		showTree(to, Math.max(map.getZoom(), 17));
		app.focus = null;
	});

	// A place picked in the search: frame its trees, not closer than street level.
	$effect(() => {
		const v = app.view;
		if (!map || !loaded || !v) return;
		stopFollowing();
		map.fitBounds([v[0], v[1], v[2], v[3]], { padding: framePadding(), maxZoom: 17 });
		app.view = null;
	});

	$effect(() => {
		if (!map || !loaded) return;
		map.setFilter('tree-selected', ['==', ['get', 'id'], app.selectedTreeId ?? '']);
	});
</script>

<div class="map" bind:this={container}></div>

<style>
	.map {
		position: absolute;
		inset: 0;
	}
	/* The location button and credits sit just above the bottom panel. */
	.map :global(.maplibregl-ctrl-bottom-right),
	.map :global(.maplibregl-ctrl-bottom-left) {
		bottom: calc(var(--panel-h, 70px) + 6px);
	}
	@media (min-width: 768px) {
		.map :global(.maplibregl-ctrl-bottom-left) {
			bottom: 0;
			left: 410px;
		}
		.map :global(.maplibregl-ctrl-bottom-right) {
			bottom: 0;
		}
	}
	.map :global(.maplibregl-ctrl-geolocate) {
		width: 52px;
		height: 52px;
	}
	.map :global(.maplibregl-ctrl-bottom-right .maplibregl-ctrl-group) {
		margin: 0 12px 12px 0;
		border: 1.5px solid var(--ink);
		border-radius: 50%;
		overflow: hidden;
		background: var(--sheet);
		box-shadow: 0 3px 10px rgb(58 50 38 / 0.18);
	}
	/* Thumb-sized map controls on phones. */
	.map :global(.maplibregl-ctrl-group button) {
		width: 44px;
		height: 44px;
	}
	.map :global(.maplibregl-ctrl-attrib-button) {
		width: 44px;
		height: 44px;
		background-position: center;
		background-repeat: no-repeat;
	}
	.map :global(.maplibregl-ctrl-attrib.maplibregl-compact) {
		min-height: 44px;
	}
</style>
