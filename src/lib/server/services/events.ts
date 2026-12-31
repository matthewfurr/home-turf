import { randomUUID } from 'node:crypto';
import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { monthDayInYear, type PlainDate } from '../../dates';
import { confirmation, eventInput, eventPatch, eventRange } from '../../schemas/events';
import { AppError, type Ctx } from '../context';
import { area, event } from '../db/schema';
import { checkInput } from '../forms';
import { getYard, yardToday } from './yard';

export type EventKind = 'last_spring_frost' | 'first_fall_frost' | 'custom';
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

/** The row without its year, which only keeps frost events unique. */
function toEvent(row: typeof event.$inferSelect): YardEvent {
	const { id, kind, title, subjectType, subjectId } = row;
	const { expectedStart, expectedEnd, actualStart, actualEnd } = row;
	return {
		id,
		kind,
		title,
		subjectType,
		subjectId,
		expectedStart,
		expectedEnd,
		actualStart,
		actualEnd
	};
}

/** The yard has no id to give, and an area has to be named, known and in use. */
async function checkSubject(
	ctx: Ctx,
	subjectType: 'yard' | 'area',
	subjectId: string | null
): Promise<void> {
	if (subjectType === 'yard') {
		if (subjectId !== null) throw invalid('subjectId', 'The yard as a whole has no area.');
		return;
	}
	if (subjectId === null) throw invalid('subjectId', 'Choose an area.');
	const [found] = await ctx.db
		.select({ archivedAt: area.archivedAt })
		.from(area)
		.where(eq(area.id, subjectId));
	if (!found) throw new AppError('not_found', 'There is no such area.');
	if (found.archivedAt) throw invalid('subjectId', 'That area is archived.');
}

function checkExpected(expectedStart: PlainDate, expectedEnd: PlainDate): void {
	if (expectedEnd < expectedStart) {
		throw invalid('expectedEnd', "The end can't be before the start.");
	}
}

/** Moves what hangs off an event when its dates change. Nothing does yet: tasks will (Task 10). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function afterEventDatesChanged(ctx: Ctx, eventId: string): Promise<void> {}

/** Adds an event of the household's own. */
export async function createEvent(ctx: Ctx, input: EventInput): Promise<YardEvent> {
	const { subjectType = 'yard', subjectId = null, ...values } = checkInput(eventInput, input);
	checkExpected(values.expectedStart, values.expectedEnd);
	await checkSubject(ctx, subjectType, subjectId);
	const [row] = await ctx.db
		.insert(event)
		.values({ id: randomUUID(), kind: 'custom', subjectType, subjectId, ...values })
		.returning();
	return toEvent(row);
}

/**
 * Changes an event. A null actual date clears that confirmation. A frost event keeps its title and
 * subject, and its expected dates come from the yard profile.
 */
export async function updateEvent(
	ctx: Ctx,
	id: string,
	patch: Partial<EventInput & { actualStart: PlainDate | null; actualEnd: PlainDate | null }>
): Promise<YardEvent> {
	const parsed = checkInput(eventPatch, patch);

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

		const subjectChanged =
			next.subjectType !== current.subjectType || next.subjectId !== current.subjectId;
		const fixed = ['title', 'expectedStart', 'expectedEnd'] as const;
		if (
			current.kind !== 'custom' &&
			(subjectChanged || fixed.some((field) => next[field] !== current[field]))
		) {
			throw invalid('form', 'A frost date comes from the yard profile. Only confirm it here.');
		}
		// An event keeps an area that has since been archived, so only a new one is checked.
		if (subjectChanged) await checkSubject(inTx, next.subjectType, next.subjectId);

		const datesChanged = dateFields.some((field) => next[field] !== current[field]);
		if (datesChanged) {
			checkExpected(next.expectedStart, next.expectedEnd);
			const start = next.actualStart ?? next.expectedStart;
			const end = next.actualEnd ?? next.expectedEnd;
			if (end < start) {
				throw next.actualStart !== current.actualStart
					? invalid('actualStart', `The start can't be after the end date, ${end}.`)
					: invalid('actualEnd', `The end can't be before the start date, ${start}.`);
			}
		}

		const [row] = await tx.update(event).set(next).where(eq(event.id, id)).returning();
		if (datesChanged) await afterEventDatesChanged(inTx, id);
		return toEvent(row);
	});
}

/** Records that an event started, finished or, for a one-day event, happened. */
export async function confirmEvent(
	ctx: Ctx,
	id: string,
	input: { edge: 'start' | 'end' | 'both'; date?: PlainDate }
): Promise<YardEvent> {
	const { edge, date = await yardToday(ctx) } = checkInput(confirmation, input);
	return updateEvent(ctx, id, {
		actualStart: edge === 'end' ? undefined : date,
		actualEnd: edge === 'start' ? undefined : date
	});
}

export async function deleteEvent(ctx: Ctx, id: string): Promise<void> {
	const { kind } = await getEvent(ctx, id);
	if (kind !== 'custom') throw invalid('form', 'A frost date cannot be deleted.');
	await ctx.db.delete(event).where(eq(event.id, id));
}

export async function getEvent(ctx: Ctx, id: string): Promise<YardEvent> {
	const [row] = await ctx.db.select().from(event).where(eq(event.id, id));
	if (!row) throw eventNotFound();
	return toEvent(row);
}

/** Events whose effective dates overlap the range, the earliest start first. */
export async function listEvents(
	ctx: Ctx,
	range: { from: PlainDate; to: PlainDate }
): Promise<YardEvent[]> {
	const { from, to } = checkInput(eventRange, range);
	const rows = await ctx.db
		.select()
		.from(event)
		.where(and(lte(effectiveStart, to), gte(effectiveEnd, from)))
		.orderBy(asc(effectiveStart), asc(event.title), asc(event.id));
	return rows.map(toEvent);
}

const frostEvents = [
	{ kind: 'last_spring_frost', title: 'Last spring frost', field: 'lastSpringFrost' },
	{ kind: 'first_fall_frost', title: 'First fall frost', field: 'firstFallFrost' }
] as const;

/**
 * Makes a year's two frost events, or moves their expected dates to the yard profile's. Confirmed
 * dates are left alone. Without a yard there is nothing to make them from.
 */
export async function ensureYardEvents(ctx: Ctx, year: number): Promise<void> {
	const profile = await getYard(ctx);
	if (!profile) return;

	for (const { kind, title, field } of frostEvents) {
		const day = monthDayInYear(profile[field], year);
		// Returns a row only if one was made or moved.
		const changed = await ctx.db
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
				target: [event.kind, event.year],
				set: { expectedStart: day, expectedEnd: day },
				setWhere: sql`${event.expectedStart} <> excluded.expected_start`
			})
			.returning({ id: event.id });
		for (const { id } of changed) await afterEventDatesChanged(ctx, id);
	}
}
