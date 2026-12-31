import type { Area, AreaKind } from '../server/services/areas';
import type { YardEvent } from '../server/services/events';
import { isFrostDate } from './anchor';

/** The colour and drawing for each kind of area. Neither is ever the only sign of which it is. */
export const areaLooks: Record<AreaKind, { dot: string; faint: string; art: string }> = {
	lawn: { dot: 'bg-area-lawn', faint: 'bg-area-lawn/30', art: '/art/area-lawn.svg' },
	bed: { dot: 'bg-area-beds', faint: 'bg-area-beds/30', art: '/art/area-bed.svg' },
	planting: { dot: 'bg-area-plants', faint: 'bg-area-plants/30', art: '/art/area-planting.svg' }
};

/** The same for an event: its area's, or for one about the whole yard its own. */
export function eventLooks(event: YardEvent, area?: Area): (typeof areaLooks)[AreaKind] {
	if (isFrostDate(event)) {
		return { dot: 'bg-frost', faint: 'bg-frost/35', art: '/art/event-frost.svg' };
	}
	if (area) return areaLooks[area.kind];
	return { dot: 'bg-tan', faint: 'bg-tan/40', art: '/art/event-flag.svg' };
}
