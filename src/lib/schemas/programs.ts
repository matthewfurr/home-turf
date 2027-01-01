import { z } from 'zod';
import { trigger } from '../engine/triggers';
import { MAX_TITLE, text, unstorable, UNSTORABLE_TEXT } from './text';

const missingName = 'Enter a name for the program.';
const tooLong = `Use ${MAX_TITLE} characters or fewer.`;

export const programInput = z.object({
	module: text('Choose a module.'),
	name: text(missingName).trim().min(1, missingName).max(MAX_TITLE, tooLong),
	subjectType: z.enum(['yard', 'area'], 'Choose what this is about.').optional(),
	subjectId: text().nullable().optional()
});

/** Where a step or an item goes, counted from 1. Past the end means last. */
const position = z.int('Use a whole number.').min(1, 'Count from 1.');

export const stepInput = z.object({
	// Left empty, the step is named after its place.
	title: text().trim().max(MAX_TITLE, tooLong).optional(),
	trigger,
	notes: text().trim().max(2000, 'Use 2,000 characters or fewer.').optional(),
	position: position.optional()
});

export const stepPatch = stepInput.partial();

export const itemInput = z.object({
	// What is in it is for the module's own schema to say.
	payload: z
		.record(z.string(), z.unknown())
		.refine((payload) => !unstorable(payload), UNSTORABLE_TEXT),
	position: position.optional()
});

export const itemPatch = itemInput.partial();

export const programListQuery = z.object({ module: text().optional() });
