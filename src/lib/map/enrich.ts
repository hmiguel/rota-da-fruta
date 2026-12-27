import type { FeatureCollection, Point } from 'geojson';
import { seasonStatus, isPickable } from '../season.ts';
import { regionOf } from '../geo.ts';
import { speciesById } from '../species.ts';
import type { TreeReports } from '../submissions.ts';
import type { Status, TreeProps } from '../types.ts';

export const OUT_COLOR = '#9ca3af';

export type EnrichedProps = TreeProps & { status: Status; color: string; pickable: boolean };
export type EnrichedFC = FeatureCollection<Point, EnrichedProps>;

/** Adds each tree's status and colour. Approved `reports` override the calendar and hide trees. */
export function enrich(
	fc: FeatureCollection<Point, TreeProps>,
	now: Date,
	reports: TreeReports | null = null
): EnrichedFC {
	const features = [];
	for (const f of fc.features) {
		const sp = speciesById(f.properties.species);
		if (!sp || sp.tier === 'excluded') continue;
		if (reports?.hidden.has(f.properties.id)) continue;
		const status = seasonStatus(sp, now, reports?.latest.get(f.properties.id), regionOf(f.geometry.coordinates));
		const pickable = isPickable(status);
		features.push({ ...f, properties: { ...f.properties, status, pickable, color: pickable ? sp.color : OUT_COLOR } });
	}
	return { type: 'FeatureCollection', features };
}
