import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { rainRange } from '../../schemas/rain';
import type { PlainDate } from '../../dates';
import type { Ctx } from '../context';
import { rainReading } from '../db/schema';
import { checkInput } from '../forms';
import type { RainDay } from '../soil/open-meteo';

const fromOpenMeteo = eq(rainReading.source, 'open-meteo');

/** Stores the rain of each day, replacing what it had for those days. */
export async function storeRain(ctx: Ctx, days: RainDay[]): Promise<void> {
	if (!days.length) return;
	await ctx.db
		.insert(rainReading)
		.values(days.map((day) => ({ ...day, source: 'open-meteo' as const, fetchedAt: ctx.now })))
		.onConflictDoUpdate({
			target: [rainReading.date, rainReading.source],
			set: { totalMm: sql`excluded.total_mm`, fetchedAt: sql`excluded.fetched_at` }
		});
}

/** The newest day there is a reading for. */
export async function latestRainDate(ctx: Ctx): Promise<PlainDate | null> {
	const [row] = await ctx.db
		.select({ date: rainReading.date })
		.from(rainReading)
		.where(fromOpenMeteo)
		.orderBy(desc(rainReading.date))
		.limit(1);
	return row?.date ?? null;
}

/** The readings from one day to another, both included, the earliest first. */
export async function listRain(
	ctx: Ctx,
	range: { from: PlainDate; to: PlainDate; limit?: number; offset?: number }
): Promise<RainDay[]> {
	const { from, to, limit, offset } = checkInput(rainRange, range);
	return ctx.db
		.select({ date: rainReading.date, totalMm: rainReading.totalMm })
		.from(rainReading)
		.where(and(fromOpenMeteo, gte(rainReading.date, from), lte(rainReading.date, to)))
		.orderBy(asc(rainReading.date))
		.limit(limit ?? Number.MAX_SAFE_INTEGER)
		.offset(offset ?? 0);
}
