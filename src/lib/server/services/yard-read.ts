/**
 * Reading the yard profile, apart from saving it, so that the services saving calls on can read it
 * without a cycle.
 */
import { eq } from 'drizzle-orm';
import type { Yard } from '#lib/schemas/yard.ts';
import { todayInZone, type PlainDate } from '#lib/dates.ts';
import type { Ctx } from '../context';
import { yard } from '../db/schema';

export async function getYard(ctx: Ctx): Promise<Yard | null> {
	const [row] = await ctx.db.select().from(yard).where(eq(yard.id, 1));
	return row ? toYard(row) : null;
}

/**
 * The yard, with its row locked until the transaction `ctx.db` is in ends. Saving the yard takes
 * the lock before it drops a place's readings, and a writer of readings before it checks the place.
 */
export async function lockYard(ctx: Ctx): Promise<Yard | null> {
	const [row] = await ctx.db.select().from(yard).where(eq(yard.id, 1)).for('update');
	return row ? toYard(row) : null;
}

type Place = Pick<Yard, 'latitude' | 'longitude' | 'timeZone'>;

/** Whether readings taken for one would be right for the other. */
export function samePlace(a: Place, b: Place): boolean {
	return a.latitude === b.latitude && a.longitude === b.longitude && a.timeZone === b.timeZone;
}

/**
 * Today where the yard is, or in UTC before there is a yard. A caller that has already loaded the
 * yard can pass it, to save reading it again.
 */
export async function yardToday(ctx: Ctx, loaded?: Yard | null): Promise<PlainDate> {
	const profile = loaded === undefined ? await getYard(ctx) : loaded;
	return todayInZone(ctx.now, profile?.timeZone ?? 'UTC');
}

/** The row without its id, which is always 1. */
export function toYard(row: typeof yard.$inferSelect): Yard {
	const { name, placeName, latitude, longitude, timeZone, updatedAt } = row;
	const { hardinessZone, lastSpringFrost, firstFallFrost } = row;
	return {
		name,
		placeName,
		latitude,
		longitude,
		timeZone,
		hardinessZone,
		lastSpringFrost,
		firstFallFrost,
		updatedAt
	};
}
