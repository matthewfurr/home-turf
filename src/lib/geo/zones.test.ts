import type { Topology } from 'topojson-specification';
import { describe, expect, it } from 'vitest';
import { zoneAt } from './zones.ts';

// Two squares side by side, sharing the edge at x = 1: '8a' on the left, '8b' on the right. The
// rings run clockwise, which d3 reads as the inside of the shape, as in the built file.
const topo: Topology = {
	type: 'Topology',
	arcs: [
		[
			[1, 1],
			[1, 0]
		],
		[
			[1, 0],
			[0, 0],
			[0, 1],
			[1, 1]
		],
		[
			[1, 1],
			[2, 1],
			[2, 0],
			[1, 0]
		]
	],
	objects: {
		zones: {
			type: 'GeometryCollection',
			geometries: [
				{ type: 'Polygon', arcs: [[0, 1]], properties: { zone: '8a' } },
				{ type: 'Polygon', arcs: [[2, -1]], properties: { zone: '8b' } }
			]
		}
	}
};

describe('zoneAt', () => {
	it('names the zone that holds the point', () => {
		expect(zoneAt(topo, 0.5, 0.5)).toBe('8a');
		expect(zoneAt(topo, 1.5, 0.5)).toBe('8b');
	});

	it('is null where there is no zone', () => {
		expect(zoneAt(topo, 5, 5)).toBeNull();
	});
});
