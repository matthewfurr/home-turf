import { geoContains } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';

// Unpacking a large topology takes long enough to notice, so each is unpacked once.
const unpacked = new WeakMap<Topology, ReturnType<typeof unpack>>();

function unpack(topology: Topology) {
	const zones = Object.values(topology.objects)[0] as GeometryCollection<{ zone: string }>;
	return feature(topology, zones).features;
}

/**
 * The hardiness zone at a point, from a zone topology such as `static/geo/phz-2023.topo.json`: its
 * first object, a collection of areas each with a `zone` property. Null outside every area.
 */
export function zoneAt(topology: Topology, longitude: number, latitude: number): string | null {
	let areas = unpacked.get(topology);
	if (!areas) unpacked.set(topology, (areas = unpack(topology)));
	const found = areas.find((area) => geoContains(area, [longitude, latitude]));
	return found?.properties.zone ?? null;
}
