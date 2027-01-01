import { z } from 'zod';
import { plainDate } from './dates';
import { pageQuery, slice } from './page';
import { text } from './text';

const missingTitle = 'Enter a title.';
const title = text(missingTitle)
	.trim()
	.min(1, missingTitle)
	.max(120, 'Use 120 characters or fewer.');

export const eventInput = z.object({
	title,
	subjectType: z.enum(['yard', 'area'], 'Choose what this is about.').optional(),
	subjectId: text().nullable().optional(),
	expectedStart: plainDate,
	expectedEnd: plainDate
});

/** What the event form sends, made into what `createEvent` takes. */
export const eventForm = z
	.discriminatedUnion(
		'length',
		[
			// A one-day event ends on the day it starts. The form's end date is hidden, whatever it holds.
			z.object({
				length: z.literal('day'),
				title,
				subjectId: text(),
				expectedStart: plainDate
			}),
			z.object({
				length: z.literal('span'),
				title,
				subjectId: text(),
				expectedStart: plainDate,
				expectedEnd: plainDate
			})
		],
		'Choose how long it lasts.'
	)
	.transform((form) => ({
		title: form.title,
		// The "Whole yard" option sends an empty string.
		subjectType: form.subjectId ? ('area' as const) : ('yard' as const),
		subjectId: form.subjectId || null,
		expectedStart: form.expectedStart,
		expectedEnd: form.length === 'day' ? form.expectedStart : form.expectedEnd
	}));

export const eventPatch = eventInput
	.extend({ actualStart: plainDate.nullable(), actualEnd: plainDate.nullable() })
	.partial();

export const confirmation = z.object({
	edge: z.enum(['start', 'end', 'both'], 'Choose what to confirm.'),
	date: plainDate.optional()
});

export const unconfirmation = confirmation.pick({ edge: true });

export const eventRange = z.object({ from: plainDate, to: plainDate, ...slice });
export const eventListQuery = eventRange.extend(pageQuery.shape);
