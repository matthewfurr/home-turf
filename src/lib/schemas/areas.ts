import { z } from 'zod';
import { text } from './text';

export const areaKinds = ['lawn', 'bed', 'planting'] as const;
export const areaKindLabels: Record<(typeof areaKinds)[number], string> = {
	lawn: 'Lawn',
	bed: 'Bed',
	planting: 'Planting'
};
export const MAX_AREA_NAME = 80;

const missingName = 'Enter a name for the area.';
const name = text(missingName)
	.trim()
	.min(1, missingName)
	.max(MAX_AREA_NAME, `Use ${MAX_AREA_NAME} characters or fewer.`);
const kind = z.enum(areaKinds, 'Choose a kind.');
const notes = text().trim().max(2000, 'Use 2,000 characters or fewer.');

export const areaInput = z.object({ name, kind, notes: notes.optional() });

export const areaPatch = areaInput.partial();
