import type { FeatureCollection, Point } from 'geojson';
import { seasonStatus, isPickable } from '../season.ts';
import { regionOf } from '../geo.ts';
import { speciesById } from '../species.ts';
import type { TreeReports, Warning } from '../submissions.ts';
import type { Status, TreeProps } from '../types.ts';

export const OUT_COLOR = '#9ca3af';

export type EnrichedProps = TreeProps & {
	status: Status;
	color: string;
	pickable: boolean;
	/** An approved problem with this tree, and when it was reported. */
	warning?: Warning['kind'];
	warnedAt?: string;
};
export type EnrichedFC = FeatureCollection<Point, EnrichedProps>;

/** Adds each tree's status and colour. Approved `reports` override the calendar and add warnings. */
export function enrich(
	fc: FeatureCollection<Point, TreeProps>,
	now: Date,
	reports: TreeReports | null = null
): EnrichedFC {
	const features = [];
	for (const f of fc.features) {
		const sp = speciesById(f.properties.species);
		if (!sp || sp.tier === 'excluded') continue;
		const report = reports?.latest.get(f.properties.id);
		const status = seasonStatus(sp, now, report, regionOf(f.geometry.coordinates));
		const w = reports?.warnings.get(f.properties.id);
		const pickable = isPickable(status);
		const properties = { ...f.properties, status, pickable, color: pickable ? sp.color : OUT_COLOR };
		features.push({
			...f,
			properties: { ...properties, ...(w && { warning: w.kind, warnedAt: w.at }) }
		});
	}
	return { type: 'FeatureCollection', features };
}
