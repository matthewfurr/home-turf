import { geoContains } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';

/**
 * The hardiness zone at a point, from a zone topology such as `static/geo/phz-2023.topojson`: its
 * first object, a collection of areas each with a `zone` property. Null outside every area.
 */
export function zoneAt(topology: Topology, longitude: number, latitude: number): string | null {
	const zones = Object.values(topology.objects)[0] as GeometryCollection<{ zone: string }>;
	const found = feature(topology, zones).features.find((area) =>
		geoContains(area, [longitude, latitude])
	);
	return found?.properties.zone ?? null;
}
