import { randomUUID } from 'node:crypto';
import { and, asc, eq, gte, isNotNull, lte, sql } from 'drizzle-orm';
import { addDays, monthDayInYear, type PlainDate } from '../../dates';
import {
	confirmation,
	eventInput,
	eventPatch,
	eventRange,
	unconfirmation
} from '../../schemas/events';
import { isStorableText } from '../../schemas/text';
import { isFixed, isMilestone, isOneDay } from '../../tasks/anchor';
import { AppError, type Ctx } from '../context';
import { event, task } from '../db/schema';
import { checkInput } from '../forms';
import { checkSubject } from './areas';
import { layOutRunsFollowing } from './runs';
import { recomputeAnchoredTasks } from './tasks';
import { lockYard, yardToday } from './yard-read';

export type EventKind = 'last_spring_frost' | 'first_fall_frost' | 'custom' | 'milestone';
export type YardEvent = {
	id: string;
	kind: EventKind;
	title: string;
	subjectType: 'yard' | 'area';
	subjectId: string | null;
	expectedStart: PlainDate;
	expectedEnd: PlainDate;
	actualStart: PlainDate | null;
	actualEnd: PlainDate | null;
	series: string;
	watch: (typeof event.$inferSelect)['watch'];
	actualBy: 'engine' | 'hand' | null;
	expectedBy: 'forecast' | 'history' | 'fallback' | null;
	fallback: string | null;
};
export type EventInput = {
	title: string;
	subjectType?: 'yard' | 'area';
	subjectId?: string | null;
	expectedStart: PlainDate;
	expectedEnd: PlainDate;
};

// An event's effective dates: what happened if that is confirmed, what was expected if not.
const effectiveStart = sql<PlainDate>`coalesce(${event.actualStart}, ${event.expectedStart})`;
const effectiveEnd = sql<PlainDate>`coalesce(${event.actualEnd}, ${event.expectedEnd})`;

const dateFields = ['expectedStart', 'expectedEnd', 'actualStart', 'actualEnd'] as const;

function eventNotFound(): AppError {
	return new AppError('not_found', 'There is no such event.');
}

function invalid(field: string, message: string): AppError {
	return new AppError('invalid', message, { [field]: message });
}

/** An id the database cannot hold names no event, and asking it would only fail. */
function checkEventId(id: string): void {
	if (!isStorableText(id)) throw eventNotFound();
}

/** The row without its year, which only keeps frost events and milestones unique. */
function toEvent(row: typeof event.$inferSelect): YardEvent {
	const { id, kind, title, subjectType, subjectId } = row;
	const { expectedStart, expectedEnd, actualStart, actualEnd } = row;
	const { series, watch, actualBy, expectedBy, fallback } = row;
	return {
		id,
		kind,
		title,
		subjectType,
		subjectId,
		expectedStart,
		expectedEnd,
		actualStart,
		actualEnd,
		series,
		watch,
		actualBy,
		expectedBy,
		fallback
	};
}

type Dates = Pick<YardEvent, (typeof dateFields)[number]>;

/**
 * Refuses dates that are out of order, naming the one in the way. `current` is what the event holds
 * now, to tell which side is being changed. The table's `event_span_ordered` check backs this up
 * for every write, the frost dates' included.
 */
function checkSpan(next: Dates, current?: Dates): void {
	if (next.expectedEnd < next.expectedStart) {
		throw invalid('expectedEnd', "The end can't be before the start.");
	}
	const start = next.actualStart ?? next.expectedStart;
	const end = next.actualEnd ?? next.expectedEnd;
	if (end >= start) return;
	if (next.actualStart !== current?.actualStart) {
		throw invalid('actualStart', `The start can't be after the end date, ${end}.`);
	}
	if (next.expectedStart !== current?.expectedStart) {
		throw invalid('expectedStart', `The start can't be after the end date, ${end}.`);
	}
	const field = next.actualEnd !== current.actualEnd ? 'actualEnd' : 'expectedEnd';
	throw invalid(field, `The end can't be before the start date, ${start}.`);
}

/**
 * The one-day rule: a one-day event is confirmed whole, with one actual date held as both, or not at
 * all. What the patch says about either date goes for both. When it says nothing, a date held on one
 * side covers the other.
 */
function keepWhole(next: Dates, patch: Partial<Dates>): void {
	if (!isOneDay(next)) return;
	const given = [patch.actualStart, patch.actualEnd].filter((date) => date !== undefined);
	const dates = given.length
		? given
		: [next.actualStart, next.actualEnd].filter((date) => date !== null);
	if (new Set(dates).size > 1) {
		const message = 'A one-day event has one actual date. Give the same for both, or clear both.';
		throw invalid('actualEnd', message);
	}
	next.actualStart = next.actualEnd = dates[0] ?? null;
}

/** Moves what hangs off an event when its dates change: the tasks and the steps that follow it. */
export async function afterEventDatesChanged(ctx: Ctx, eventId: string): Promise<void> {
	// The runs first: whoever lays one out holds runs before tasks.
	await layOutRunsFollowing(ctx, eventId);
	await recomputeAnchoredTasks(ctx, eventId);
}

/** Adds an event of the household's own. */
export async function createEvent(ctx: Ctx, input: EventInput): Promise<YardEvent> {
	const { subjectType = 'yard', subjectId = null, ...values } = checkInput(eventInput, input);
	checkSpan({ ...values, actualStart: null, actualEnd: null });
	await checkSubject(ctx, subjectType, subjectId);
	const [row] = await ctx.db
		.insert(event)
		.values({ id: randomUUID(), kind: 'custom', subjectType, subjectId, ...values })
		.returning();
	return toEvent(row);
}

/**
 * Changes an event. A null actual date clears that confirmation. A frost event and a milestone keep
 * their title and subject, and their expected dates come from the yard profile or the readings.
 */
export async function updateEvent(
	ctx: Ctx,
	id: string,
	patch: Partial<EventInput & { actualStart: PlainDate | null; actualEnd: PlainDate | null }>
): Promise<YardEvent> {
	const parsed = checkInput(eventPatch, patch);
	checkEventId(id);

	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		// Held, so that two changes at once cannot each pass the date checks and then clash.
		const [current] = await tx.select().from(event).where(eq(event.id, id)).for('update');
		if (!current) throw eventNotFound();

		const next = { ...current };
		for (const [field, value] of Object.entries(parsed)) {
			if (value !== undefined) Object.assign(next, { [field]: value });
		}
		// Moving an event to the yard leaves its area behind.
		if (parsed.subjectType === 'yard' && parsed.subjectId === undefined) next.subjectId = null;
		keepWhole(next, parsed);

		const subjectChanged =
			next.subjectType !== current.subjectType || next.subjectId !== current.subjectId;
		const fixed = ['title', 'expectedStart', 'expectedEnd'] as const;
		if (
			isFixed(current) &&
			(subjectChanged || fixed.some((field) => next[field] !== current[field]))
		) {
			const message = isMilestone(current)
				? 'A milestone comes from the readings. Only confirm it here.'
				: 'A frost date comes from the yard profile. Only confirm it here.';
			throw invalid('form', message);
		}
		// An event keeps an area that has since been archived, so only a new one is checked.
		if (subjectChanged) await checkSubject(inTx, next.subjectType, next.subjectId);

		const datesChanged = dateFields.some((field) => next[field] !== current[field]);
		if (datesChanged) checkSpan(next, current);
		const actualChanged =
			next.actualStart !== current.actualStart || next.actualEnd !== current.actualEnd;
		if (isMilestone(current) && actualChanged) {
			next.actualBy = next.actualStart || next.actualEnd ? 'hand' : null;
		}

		const [row] = await tx.update(event).set(next).where(eq(event.id, id)).returning();
		if (datesChanged) await afterEventDatesChanged(inTx, id);
		return toEvent(row);
	});
}

type Edge = 'start' | 'end' | 'both';

/** The patch that gives the named edge an actual date, or takes it away. */
function actualDates(edge: Edge, date: PlainDate | null) {
	return {
		actualStart: edge === 'end' ? undefined : date,
		actualEnd: edge === 'start' ? undefined : date
	};
}

/**
 * Records that an event started, finished or, for a one-day event, happened. A one-day event takes
 * the date for both, whichever edge is named.
 */
export async function confirmEvent(
	ctx: Ctx,
	id: string,
	input: { edge: Edge; date?: PlainDate }
): Promise<YardEvent> {
	const { edge, date = await yardToday(ctx) } = checkInput(confirmation, input);
	return updateEvent(ctx, id, actualDates(edge, date));
}

/**
 * Takes a confirmation back, leaving what was expected. A one-day event loses its whole
 * confirmation, whichever edge is named.
 */
export async function unconfirmEvent(
	ctx: Ctx,
	id: string,
	input: { edge: Edge }
): Promise<YardEvent> {
	const { edge } = checkInput(unconfirmation, input);
	return updateEvent(ctx, id, actualDates(edge, null));
}

/** Removes an event. Tasks that followed it keep the dates they have. */
export async function deleteEvent(ctx: Ctx, id: string): Promise<void> {
	checkEventId(id);
	await ctx.db.transaction(async (tx) => {
		// Held, so that no task can start following it while it goes.
		const [current] = await tx.select().from(event).where(eq(event.id, id)).for('update');
		if (!current) throw eventNotFound();
		if (isFixed(current)) {
			const what = isMilestone(current) ? 'A milestone' : 'A frost date';
			throw invalid('form', `${what} cannot be deleted.`);
		}
		await tx
			.update(task)
			.set({
				anchorEventId: null,
				anchorEdge: null,
				anchorOffsetDays: null,
				anchorWindowDays: null
			})
			.where(eq(task.anchorEventId, id));
		await tx.delete(event).where(eq(event.id, id));
	});
}

export async function getEvent(ctx: Ctx, id: string): Promise<YardEvent> {
	checkEventId(id);
	const [row] = await ctx.db.select().from(event).where(eq(event.id, id));
	if (!row) throw eventNotFound();
	return toEvent(row);
}

/** Events whose effective dates overlap the range, the earliest start first. */
export async function listEvents(
	ctx: Ctx,
	range: { from: PlainDate; to: PlainDate; limit?: number; offset?: number }
): Promise<YardEvent[]> {
	const { from, to, limit, offset } = checkInput(eventRange, range);
	const rows = await ctx.db
		.select()
		.from(event)
		.where(and(lte(effectiveStart, to), gte(effectiveEnd, from)))
		.orderBy(asc(effectiveStart), asc(event.title), asc(event.id))
		.limit(limit ?? Number.MAX_SAFE_INTEGER)
		.offset(offset ?? 0);
	return rows.map(toEvent);
}

/** The events a new task can follow: from what has lately ended to a year ahead. */
export async function listAnchorChoices(ctx: Ctx): Promise<YardEvent[]> {
	const today = await yardToday(ctx);
	return listEvents(ctx, { from: addDays(today, -30), to: addDays(today, 365) });
}

const frostEvents = [
	{ kind: 'last_spring_frost', title: 'Last spring frost', field: 'lastSpringFrost' },
	{ kind: 'first_fall_frost', title: 'First fall frost', field: 'firstFallFrost' }
] as const;

/**
 * Holds every event that comes round each year until the transaction ends. Taken before changing
 * more than one of them: runs are laid out after each change, and someone confirming another of them
 * meanwhile holds it while waiting for those runs.
 */
export async function holdYearlyEvents(ctx: Ctx): Promise<void> {
	await ctx.db
		.select({ id: event.id })
		.from(event)
		.where(isNotNull(event.year))
		.orderBy(asc(event.id))
		.for('update');
}

/**
 * Makes a year's two frost events, or moves their expected dates to the yard profile's. Confirmed
 * dates are left alone. Without a yard there is nothing to make them from. All of it happens or none
 * does, the moving of tasks included.
 */
export async function ensureYardEvents(ctx: Ctx, year: number): Promise<void> {
	await ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		// Held as saving the yard holds it, so that the two never make or move the same events at once.
		const profile = await lockYard(inTx);
		if (!profile) return;
		await holdYearlyEvents(inTx);

		for (const { kind, title, field } of frostEvents) {
			const day = monthDayInYear(profile[field], year);
			// Returns a row only if one was made or moved.
			const changed = await tx
				.insert(event)
				.values({
					id: randomUUID(),
					kind,
					title,
					year,
					subjectType: 'yard',
					expectedStart: day,
					expectedEnd: day
				})
				.onConflictDoUpdate({
					target: [event.kind, event.series, event.year],
					set: { expectedStart: day, expectedEnd: day },
					setWhere: sql`${event.expectedStart} <> excluded.expected_start`
				})
				.returning({ id: event.id });
			for (const { id } of changed) await afterEventDatesChanged(inTx, id);
		}
	});
}
