import { and, asc, desc, eq, gte, lt, lte, sql } from 'drizzle-orm';
import { soilRange } from '../../schemas/soil';
import type { Yard } from '../../schemas/yard';
import { addDays, type PlainDate } from '../../dates';
import type { Ctx } from '../context';
import { soilReading } from '../db/schema';
import { checkInput } from '../forms';
import { fetchSoilHistory, fetchWeather, type SoilDay } from '../soil/open-meteo';
import { latestRainDate, storeRain } from './rain';
import { getYard, lockYard, samePlace, yardToday } from './yard-read';

/** The depth of Open-Meteo's readings. */
export const SOIL_DEPTH_CM = 6;

export type SoilReading = SoilDay & { source: (typeof soilReading.$inferSelect)['source'] };

const soilDay = {
	date: soilReading.date,
	meanC: soilReading.meanC,
	minC: soilReading.minC,
	maxC: soilReading.maxC,
	source: soilReading.source
};

// A day can have a reading from each source, and Agromonitoring's is then the one used. It is also
// the first of the two by name, which is what this order goes by.
const preferred = asc(soilReading.source);

const fromOpenMeteo = eq(soilReading.source, 'open-meteo');

/**
 * Fetches the soil temperature and rainfall of the days before today and stores them, replacing what
 * it had for those days. A fetch goes back a week, or 92 days when there is no rain stored or the
 * newest is more than a week old: rain is summed over months, so a gap would not do. The forecast is
 * returned and not stored, since it is out of date by the next day. Null without a yard, and when
 * the yard moved while the fetch was under way, which stores nothing.
 */
export async function refreshWeather(
	ctx: Ctx,
	fetchFn?: typeof fetch
): Promise<{ soilForecast: SoilDay[] } | null> {
	const profile = await getYard(ctx);
	if (!profile) return null;
	const { latitude, longitude, timeZone } = profile;
	const today = await yardToday(ctx, profile);
	const newest = await latestRainDate(ctx);
	const pastDays = !newest || newest < addDays(today, -7) ? 92 : 7;

	const { soil, soilForecast, rain } = await fetchWeather(
		{ latitude, longitude, timeZone, today, pastDays },
		fetchFn
	);
	const stored = await writeFor(ctx, profile, async (inTx) => {
		await storeSoil(inTx, soil);
		await storeRain(inTx, rain);
	});
	return stored ? { soilForecast } : null;
}

/**
 * Fetches soil temperature for the five full calendar years before this one, so that there are past
 * years to compare with, and for this year up to the first day stored of it, so that the year is
 * whole. The past years are asked for until a reading more than 400 days old is stored, and this
 * year until its readings reach January 1. It is one request a year, and all are stored together at
 * the end: if one of them fails nothing is kept, since a part would pass for the whole and the rest
 * would never be asked for again. Returns how many days it stored: none without a yard, or when the
 * yard moved meanwhile.
 */
export async function backfillSoilHistory(ctx: Ctx, fetchFn?: typeof fetch): Promise<number> {
	const profile = await getYard(ctx);
	if (!profile) return 0;
	const { latitude, longitude, timeZone } = profile;
	const today = await yardToday(ctx, profile);
	const thisYear = Number(today.slice(0, 4));
	const newYear = `${thisYear}-01-01`;

	const ranges: { from: PlainDate; to: PlainDate }[] = [];
	const old = await ctx.db.$count(
		soilReading,
		and(fromOpenMeteo, lt(soilReading.date, addDays(today, -400)))
	);
	if (!old) {
		for (let year = thisYear - 5; year < thisYear; year++) {
			ranges.push({ from: `${year}-01-01`, to: `${year}-12-31` });
		}
	}
	const [first] = await ctx.db
		.select({ date: soilReading.date })
		.from(soilReading)
		.where(and(fromOpenMeteo, gte(soilReading.date, newYear)))
		.orderBy(asc(soilReading.date))
		.limit(1);
	// With nothing stored of this year, every finished day of it is missing.
	const firstStored = first?.date ?? today;
	if (firstStored > newYear) ranges.push({ from: newYear, to: addDays(firstStored, -1) });
	if (!ranges.length) return 0;

	// By date, since one insert cannot write the same day twice.
	const days = new Map<PlainDate, SoilDay>();
	for (const range of ranges) {
		const got = await fetchSoilHistory({ latitude, longitude, timeZone, ...range }, fetchFn);
		for (const day of got) days.set(day.date, day);
	}
	const stored = await writeFor(ctx, profile, (inTx) => storeSoil(inTx, [...days.values()]));
	return stored ? days.size : 0;
}

/**
 * Writes what was fetched for `place`, unless the yard has since been put somewhere else. A fetch
 * takes long enough for that to happen, and the old place's readings would then outlast the ones
 * dropped by the move. Says whether it wrote.
 */
export async function writeFor(
	ctx: Ctx,
	place: Yard,
	write: (inTx: Ctx) => Promise<void>
): Promise<boolean> {
	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		const now = await lockYard(inTx);
		if (!now || !samePlace(now, place)) return false;
		await write(inTx);
		return true;
	});
}

/** Stores a reading for each day, replacing what that source had for it at that depth. */
export async function storeSoil(
	ctx: Ctx,
	days: SoilDay[],
	depthCm: number = SOIL_DEPTH_CM,
	source: SoilReading['source'] = 'open-meteo'
): Promise<void> {
	if (!days.length) return;
	await ctx.db
		.insert(soilReading)
		.values(
			days.map((day) => ({
				...day,
				depthCm,
				source,
				fetchedAt: ctx.now
			}))
		)
		.onConflictDoUpdate({
			target: [soilReading.date, soilReading.depthCm, soilReading.source],
			set: {
				meanC: sql`excluded.mean_c`,
				minC: sql`excluded.min_c`,
				maxC: sql`excluded.max_c`,
				fetchedAt: sql`excluded.fetched_at`
			}
		});
}

/** The newest day there is a reading for. */
export async function latestSoil(ctx: Ctx): Promise<SoilReading | null> {
	const [row] = await ctx.db
		.select(soilDay)
		.from(soilReading)
		.orderBy(desc(soilReading.date), preferred)
		.limit(1);
	return row ?? null;
}

/** One reading a day from one day to another, both included, the earliest first. */
export async function listSoil(
	ctx: Ctx,
	range: { from: PlainDate; to: PlainDate; limit?: number; offset?: number }
): Promise<SoilReading[]> {
	const { from, to, limit, offset } = checkInput(soilRange, range);
	return ctx.db
		.selectDistinctOn([soilReading.date], soilDay)
		.from(soilReading)
		.where(and(gte(soilReading.date, from), lte(soilReading.date, to)))
		.orderBy(asc(soilReading.date), preferred)
		.limit(limit ?? Number.MAX_SAFE_INTEGER)
		.offset(offset ?? 0);
}
