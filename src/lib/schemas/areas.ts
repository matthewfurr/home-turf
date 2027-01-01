import { z } from 'zod';
import { text } from './text';

export const areaKinds = ['lawn', 'bed', 'planting'] as const;

const missingName = 'Enter a name for the area.';
const name = text(missingName).trim().min(1, missingName).max(80, 'Use 80 characters or fewer.');
const kind = z.enum(areaKinds, 'Choose a kind.');
const notes = text().trim().max(2000, 'Use 2,000 characters or fewer.');

export const areaInput = z.object({ name, kind, notes: notes.optional() });

export const areaPatch = areaInput.partial();
