import { eq } from 'drizzle-orm';
import { yardInput, type Yard, type YardInput } from '#lib/schemas/yard.ts';
import { todayInZone, type PlainDate } from '#lib/dates.ts';
import type { Ctx } from '../context';
import { soilReading, yard } from '../db/schema';
import { checkInput } from '../forms';
import { ensureYardEvents } from './events';
import { yardMoved } from './yard-moved';

export async function getYard(ctx: Ctx): Promise<Yard | null> {
	const [row] = await ctx.db.select().from(yard).where(eq(yard.id, 1));
	return row ? toYard(row) : null;
}

/**
 * Creates the yard profile, or replaces it. Anyone in the household may. A yard that is new, or has
 * moved, drops the soil readings of the old place and asks for its own, without waiting for them.
 */
export async function saveYard(ctx: Ctx, input: YardInput): Promise<Yard> {
	const values = { ...checkInput(yardInput, input), updatedAt: ctx.now };
	const { saved, moved } = await ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		const before = await getYard(inTx);
		const moved =
			before?.latitude !== values.latitude ||
			before.longitude !== values.longitude ||
			before.timeZone !== values.timeZone;
		if (moved) await tx.delete(soilReading);
		const [row] = await tx
			.insert(yard)
			.values({ id: 1, ...values })
			.onConflictDoUpdate({ target: yard.id, set: values })
			.returning();
		const saved = toYard(row);
		// The frost events of this year and next follow the profile.
		const year = Number((await yardToday(inTx, saved)).slice(0, 4));
		await ensureYardEvents(inTx, year);
		await ensureYardEvents(inTx, year + 1);
		return { saved, moved };
	});
	// After the commit, so that whoever hears it reads the new place.
	if (moved) yardMoved();
	return saved;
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
function toYard(row: typeof yard.$inferSelect): Yard {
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
