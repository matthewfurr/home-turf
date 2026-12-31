import type { AreaKind } from '../server/services/areas';

/** The colour and drawing for each kind of area. Neither is ever the only sign of which it is. */
export const areaLooks: Record<AreaKind, { dot: string; art: string }> = {
	lawn: { dot: 'bg-area-lawn', art: '/art/area-lawn.svg' },
	bed: { dot: 'bg-area-beds', art: '/art/area-bed.svg' },
	planting: { dot: 'bg-area-plants', art: '/art/area-planting.svg' }
};
