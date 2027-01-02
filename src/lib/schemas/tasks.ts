import { z } from 'zod';
import { plainDate } from './dates';
import { pageQuery, slice } from './page';
import { text, title, unstorable, UNSTORABLE_TEXT } from './text';
import { webAddress } from './url';

export const taskStatuses = ['todo', 'done', 'skipped'] as const;
export const taskOrigins = ['manual', 'rule', 'ai'] as const;

const notes = text().trim().max(2000, 'Use 2,000 characters or fewer.');
// A form's "No area" option sends an empty string.
const areaId = text()
	.nullable()
	.transform((id) => id || null);

function days(min: number, max: number, message: string) {
	return z.number(message).int(message).min(min, message).max(max, message);
}

const offsetMessage = 'Use a whole number of days from -730 to 730.';
export const offsetDays = days(-730, 730, offsetMessage);
const windowMessage = 'Use a whole number of days from 1 to 366.';
const windowDays = days(1, 366, windowMessage);

const anchor = z.object({
	eventId: text('Choose an event.'),
	edge: z.enum(['start', 'end'], 'Choose the start or the end of the event.'),
	offsetDays,
	windowDays: windowDays.default(7)
});

function endsBeforeStart(w: { dueStart?: string; dueEnd?: string }): boolean {
	return w.dueStart !== undefined && w.dueEnd !== undefined && w.dueEnd < w.dueStart;
}
const orderMessage = "The end can't be before the start.";

/** What a caller from outside may say about a new task. */
const requested = {
	title,
	notes: notes.optional(),
	areaId: areaId.optional(),
	sourceUrl: webAddress.nullable().optional(),
	dueStart: plainDate.optional(),
	dueEnd: plainDate.optional(),
	anchor: anchor.optional()
};

type Due = { dueStart?: string; dueEnd?: string; anchor?: unknown };

/** Either both dates or an anchor, and never some of each. */
function datesOrAnchor(input: Due): boolean {
	return input.anchor
		? input.dueStart === undefined && input.dueEnd === undefined
		: input.dueStart !== undefined && input.dueEnd !== undefined;
}
const datesOrAnchorMessage = 'Give either a start and end date, or an event to follow.';

/** For the API and forms. It has no `origin`, so what they make is always `manual`. */
export const taskRequest = z
	.object(requested)
	.refine(datesOrAnchor, datesOrAnchorMessage)
	.refine((input) => !endsBeforeStart(input), { path: ['dueEnd'], message: orderMessage });

/** What `createTask` takes. The app's own code can also say that a rule or the AI made a task. */
export const taskInput = z
	.object({
		...requested,
		origin: z.enum(taskOrigins, 'Choose where this came from.').optional()
	})
	.refine(({ origin = 'manual', sourceUrl }) => origin === 'manual' || Boolean(sourceUrl), {
		path: ['sourceUrl'],
		message: 'A task made by a rule or the AI needs a link to its source.'
	})
	.refine(datesOrAnchor, datesOrAnchorMessage)
	.refine((input) => !endsBeforeStart(input), { path: ['dueEnd'], message: orderMessage });

export const taskPatch = z.object({ title, notes, areaId }).partial();

export const taskWindow = z
	.object({ dueStart: plainDate, dueEnd: plainDate })
	.refine((w) => !endsBeforeStart(w), { path: ['dueEnd'], message: orderMessage });

/** A number as a form sends it. Left empty, it is missing, not zero. */
function typedNumber(message: string, number: z.ZodType<number, number>) {
	return z.string(message).trim().min(1, message).transform(Number).pipe(number);
}

/** The part of the task form that ties a task to an event. */
export const anchorForm = z.object({
	eventId: text('Choose an event.').min(1, 'Choose an event.'),
	edge: anchor.shape.edge,
	offsetDays: typedNumber(offsetMessage, offsetDays),
	windowDays: typedNumber(windowMessage, windowDays)
});

const described = { title, notes, areaId };

/** What the add-task form sends, made into what `createTask` takes. */
export const taskForm = z
	.discriminatedUnion(
		'when',
		[
			z.object({ when: z.literal('dates'), ...described, ...taskWindow.shape }),
			z.object({ when: z.literal('event'), ...described, ...anchorForm.shape })
		],
		'Choose when it is due.'
	)
	.refine((form) => form.when === 'event' || !endsBeforeStart(form), {
		path: ['dueEnd'],
		message: orderMessage
	})
	.transform((form) => {
		const { title, notes, areaId } = form;
		if (form.when === 'dates') {
			return { title, notes, areaId, dueStart: form.dueStart, dueEnd: form.dueEnd };
		}
		const { eventId, edge, offsetDays, windowDays } = form;
		return { title, notes, areaId, anchor: { eventId, edge, offsetDays, windowDays } };
	});

export const completion = z.object({
	on: plainDate.optional(),
	details: z
		.record(z.string(), z.unknown())
		// Stored as jsonb, whose keys and strings take the same rule as any text.
		.refine((details) => !unstorable(details), UNSTORABLE_TEXT)
		.optional()
});

export const taskFilter = z.object({
	status: z.enum(taskStatuses, 'Choose a status.').optional(),
	areaId: text().optional(),
	from: plainDate.optional(),
	to: plainDate.optional(),
	...slice
});

export const logFilter = z.object({
	from: plainDate.optional(),
	to: plainDate.optional(),
	taskId: text().optional(),
	...slice
});

export const taskListQuery = taskFilter.extend(pageQuery.shape);
export const logListQuery = logFilter.extend(pageQuery.shape);
