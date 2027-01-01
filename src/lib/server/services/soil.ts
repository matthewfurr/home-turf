import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { soilRange } from '../../schemas/soil';
import type { PlainDate } from '../../dates';
import type { Ctx } from '../context';
import { soilReading } from '../db/schema';
import { checkInput } from '../forms';
import { fetchWeather, type SoilDay } from '../soil/open-meteo';
import { getYard, yardToday } from './yard';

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
 * Fetches the past week's soil temperature for the yard and stores it, replacing what it had for
 * those days. Returns how many days it stored: none without a yard.
 */
export async function refreshSoil(ctx: Ctx, fetchFn?: typeof fetch): Promise<number> {
	const profile = await getYard(ctx);
	if (!profile) return 0;
	const { latitude, longitude, timeZone } = profile;
	const today = await yardToday(ctx, profile);

	const { soil: days } = await fetchWeather(
		{ latitude, longitude, timeZone, today, pastDays: 7 },
		fetchFn
	);
	if (!days.length) return 0;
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
	return days.length;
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
