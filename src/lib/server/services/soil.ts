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

export const SOIL_DEPTH_CM = 6;

const soilDay = {
	date: soilReading.date,
	meanC: soilReading.meanC,
	minC: soilReading.minC,
	maxC: soilReading.maxC
};

const atSoilDepth = and(
	eq(soilReading.depthCm, SOIL_DEPTH_CM),
	eq(soilReading.source, 'open-meteo')
);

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
 * Fetches soil temperature for the five full calendar years before this one, one request a year, so
 * that there are past years to compare with. It does nothing once a reading more than 400 days old
 * is stored. The years are stored together at the end: if one of them fails nothing is kept, since
 * a part of them would pass for the whole and the rest would never be asked for again. Returns how
 * many days it stored: none without a yard, or when the yard moved meanwhile.
 */
export async function backfillSoilHistory(ctx: Ctx, fetchFn?: typeof fetch): Promise<number> {
	const profile = await getYard(ctx);
	if (!profile) return 0;
	const { latitude, longitude, timeZone } = profile;
	const today = await yardToday(ctx, profile);

	const old = await ctx.db.$count(
		soilReading,
		and(atSoilDepth, lt(soilReading.date, addDays(today, -400)))
	);
	if (old) return 0;

	const thisYear = Number(today.slice(0, 4));
	// By date, since one insert cannot write the same day twice.
	const days = new Map<PlainDate, SoilDay>();
	for (let year = thisYear - 5; year < thisYear; year++) {
		const range = { from: `${year}-01-01`, to: `${year}-12-31` };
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
async function writeFor(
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

async function storeSoil(ctx: Ctx, days: SoilDay[]): Promise<void> {
	if (!days.length) return;
	await ctx.db
		.insert(soilReading)
		.values(
			days.map((day) => ({
				...day,
				depthCm: SOIL_DEPTH_CM,
				source: 'open-meteo' as const,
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
export async function latestSoil(ctx: Ctx): Promise<SoilDay | null> {
	const [row] = await ctx.db
		.select(soilDay)
		.from(soilReading)
		.where(atSoilDepth)
		.orderBy(desc(soilReading.date))
		.limit(1);
	return row ?? null;
}

/** The readings from one day to another, both included, the earliest first. */
export async function listSoil(
	ctx: Ctx,
	range: { from: PlainDate; to: PlainDate; limit?: number; offset?: number }
): Promise<SoilDay[]> {
	const { from, to, limit, offset } = checkInput(soilRange, range);
	return ctx.db
		.select(soilDay)
		.from(soilReading)
		.where(and(atSoilDepth, gte(soilReading.date, from), lte(soilReading.date, to)))
		.orderBy(asc(soilReading.date))
		.limit(limit ?? Number.MAX_SAFE_INTEGER)
		.offset(offset ?? 0);
}
