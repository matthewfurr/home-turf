/**
 * Milestones: one-day events that happen when the readings say so. Their dates are written to the
 * table here and not through `updateEvent`, which takes a change of actual date as made by hand and
 * refuses to move an expected one.
 */
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { addDays, type PlainDate } from '../../dates';
import { crossing, expectedOn, PAST_YEARS, type Watch } from '../../engine/milestones';
import { seriesOf } from '../../engine/triggers';
import { AppError, type Ctx } from '../context';
import { event } from '../db/schema';
import { measures, type Measure, type MeasureRegistry } from '../engine/measures';
import type { SoilDay } from '../soil/open-meteo';
import { afterEventDatesChanged, getEvent, type YardEvent } from './events';
import { lockYard, yardToday } from './yard-read';

/** After this many days without a reading, they have stopped. */
const STALE_DAYS = 3;

/**
 * The year's readings of the days that are over: today's are not all in, so a day's figure is not
 * known until the next.
 */
function readingsOf(ctx: Ctx, measure: Measure, year: number, today: PlainDate) {
	const yearEnd = `${year}-12-31`;
	const yesterday = addDays(today, -1);
	return measure.daily(ctx, `${year}-01-01`, yesterday < yearEnd ? yesterday : yearEnd);
}

const historyOf = (ctx: Ctx, measure: Measure, year: number) =>
	measure.daily(ctx, `${year - PAST_YEARS}-01-01`, `${year - 1}-12-31`);

/**
 * The year's milestone for a watched reading, made if it is not there. A new one is expected when
 * the stored readings say, or failing them on `fallback`, an 'MM-DD'.
 */
export async function ensureMilestone(
	ctx: Ctx,
	watch: Watch,
	year: number,
	fallback?: string,
	registry: MeasureRegistry = measures
): Promise<YardEvent> {
	const series = seriesOf(watch);
	const theOne = and(eq(event.kind, 'milestone'), eq(event.series, series), eq(event.year, year));
	const find = () => ctx.db.select({ id: event.id }).from(event).where(theOne);
	const [existing] = await find();
	if (existing) return getEvent(ctx, existing.id);

	const measure = registry[watch.measure];
	if (!measure) throw new AppError('invalid', 'Home Turf has no such reading.');
	const today = await yardToday(ctx);
	const expected = expectedOn({
		watch,
		year,
		today,
		readings: await readingsOf(ctx, measure, year, today),
		forecast: [],
		history: await historyOf(ctx, measure, year),
		fallback
	});
	if (!expected) {
		const message = 'Home Turf has no past readings for this yet. Give a usual date.';
		throw new AppError('invalid', message, { fallback: message });
	}

	await ctx.db
		.insert(event)
		.values({
			id: randomUUID(),
			kind: 'milestone',
			title: measure.title(watch),
			year,
			series,
			watch,
			subjectType: 'yard',
			expectedStart: expected.on,
			expectedEnd: expected.on,
			expectedBy: expected.by
		})
		// Another request can have made it meanwhile.
		.onConflictDoNothing();
	const [made] = await find();
	return getEvent(ctx, made.id);
}

/**
 * Brings the milestones of this year and next up to date with the readings: those that have happened
 * are confirmed, and the rest are expected when the readings and the forecast now say. One confirmed
 * by hand is left alone. Returns how many changed.
 */
export async function refreshMilestones(
	ctx: Ctx,
	soilForecast: SoilDay[],
	registry: MeasureRegistry = measures
): Promise<number> {
	const today = await yardToday(ctx);
	const year = Number(today.slice(0, 4));
	const rows = await ctx.db
		.select({ id: event.id })
		.from(event)
		.where(
			and(
				eq(event.kind, 'milestone'),
				inArray(event.year, [year, year + 1]),
				or(isNull(event.actualBy), ne(event.actualBy, 'hand'))
			)
		)
		.orderBy(asc(event.year), asc(event.series));

	let changed = 0;
	for (const { id } of rows) {
		if (await refreshOne(ctx, id, today, soilForecast, registry)) changed++;
	}
	return changed;
}

/** Brings one milestone up to date, and says whether that changed it. */
async function refreshOne(
	ctx: Ctx,
	id: string,
	today: PlainDate,
	soilForecast: SoilDay[],
	registry: MeasureRegistry
): Promise<boolean> {
	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		// Held as saving the yard holds it, so that the readings of a place being left confirm nothing.
		await lockYard(inTx);
		// Held too, and looked at again: someone may have confirmed it by hand meanwhile.
		const [row] = await tx.select().from(event).where(eq(event.id, id)).for('update');
		if (!row?.watch || !row.year || row.actualBy === 'hand') return false;
		const { watch, year } = row;
		// A module that is gone may have left milestones behind.
		const measure = registry[watch.measure];
		if (!measure) return false;

		const readings = await readingsOf(inTx, measure, year, today);
		const happened = crossing(readings, watch, year);
		let next: Partial<typeof event.$inferInsert>;
		if (happened) {
			if (row.actualStart === happened) return false;
			next = { actualStart: happened, actualEnd: happened, actualBy: 'engine' };
		} else {
			// What has happened is no longer expected.
			if (row.actualStart) return false;
			const lately = await measure.daily(inTx, addDays(today, -STALE_DAYS), today);
			if (!lately.length) return false;
			const expected = expectedOn({
				watch,
				year,
				today,
				readings,
				forecast:
					measure.id === 'soil_temp'
						? soilForecast.map(({ date, meanC }) => ({ date, value: meanC }))
						: [],
				history: await historyOf(inTx, measure, year),
				// With nothing else to go on, the date it has serves as the usual one.
				fallback: row.expectedStart.slice(5)
			});
			if (!expected) return false;
			const { on, by } = expected;
			if (row.expectedStart === on && row.expectedBy === by) return false;
			next = { expectedStart: on, expectedEnd: on, expectedBy: by };
		}

		await tx.update(event).set(next).where(eq(event.id, id));
		await afterEventDatesChanged(inTx, id);
		return true;
	});
}

/** Takes back what the readings confirmed, for when they were of a place the yard has left. */
export async function resetMilestones(ctx: Ctx): Promise<void> {
	await ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		const reset = await tx
			.update(event)
			.set({ actualStart: null, actualEnd: null, actualBy: null })
			.where(and(eq(event.kind, 'milestone'), eq(event.actualBy, 'engine')))
			.returning({ id: event.id });
		for (const { id } of reset) await afterEventDatesChanged(inTx, id);
	});
}
