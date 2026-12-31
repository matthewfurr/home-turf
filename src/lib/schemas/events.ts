import { z } from 'zod';
import { plainDate } from './dates';

const missingTitle = 'Enter a title.';
const title = z
	.string(missingTitle)
	.trim()
	.min(1, missingTitle)
	.max(120, 'Use 120 characters or fewer.');

export const eventInput = z.object({
	title,
	subjectType: z.enum(['yard', 'area'], 'Choose what this is about.').optional(),
	subjectId: z.string().nullable().optional(),
	expectedStart: plainDate,
	expectedEnd: plainDate
});

export const eventPatch = eventInput
	.extend({ actualStart: plainDate.nullable(), actualEnd: plainDate.nullable() })
	.partial();

export const confirmation = z.object({
	edge: z.enum(['start', 'end', 'both'], 'Choose what to confirm.'),
	date: plainDate.optional()
});

export const unconfirmation = confirmation.pick({ edge: true });

export const eventRange = z.object({ from: plainDate, to: plainDate });
