import { z } from 'zod';
import { isMonthDay } from '../schemas/dates';
import { offsetDays } from '../schemas/tasks';
import { text } from '../schemas/text';
import type { Watch } from './milestones';
import type { Trigger } from './types';

/** What tells one watched reading's milestones from another's. A year has one of each. */
export function seriesOf({ measure, direction, value }: Watch): string {
	return `milestone:${measure}:${direction}:${value.toFixed(1)}`;
}

const days = z.int().min(0).max(366);
/** A span that has to cover at least the one day. */
const daysOfSpan = days.min(1);
const monthDay = text().refine(isMonthDay, "Enter a day of the year, like '03-20'.");
const name = text().min(1);

/** What sets a step off, as it is sent in and stored. */
export const trigger: z.ZodType<Trigger> = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('date'), on: monthDay, windowDays: daysOfSpan }),
	z.object({
		kind: z.literal('event'),
		series: name,
		edge: z.enum(['start', 'end']),
		offsetDays,
		beforeDays: days,
		afterDays: days
	}),
	z.object({
		kind: z.literal('milestone'),
		measure: name,
		direction: z.enum(['rises', 'falls']),
		value: z.number(),
		beforeDays: days,
		afterDays: days,
		fallback: monthDay.optional()
	}),
	z
		.object({
			kind: z.literal('after'),
			stepId: name,
			itemId: name.optional(),
			minDays: days,
			maxDays: daysOfSpan
		})
		.refine((t) => t.maxDays >= t.minDays, {
			path: ['maxDays'],
			message: 'The longest gap cannot be shorter than the shortest one.'
		}),
	z
		.object({
			kind: z.literal('whenever'),
			measure: name,
			lookbackDays: daysOfSpan,
			aggregate: z.enum(['sum', 'mean']),
			below: z.number().optional(),
			above: z.number().optional(),
			windowDays: daysOfSpan,
			restDays: days
		})
		.refine((t) => (t.below === undefined) !== (t.above === undefined), {
			path: ['below'],
			message: 'Give a value to be below or one to be above, not both.'
		})
]);

/** The yearly series a trigger follows, if it follows one. */
export function seriesFor(t: Trigger): string | null {
	if (t.kind === 'event') return t.series;
	if (t.kind === 'milestone') return seriesOf(t);
	return null;
}
