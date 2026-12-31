import { eq } from 'drizzle-orm';
import { yardInput, type Yard, type YardInput } from '#lib/schemas/yard.ts';
import { todayInZone, type PlainDate } from '#lib/dates.ts';
import { AppError, type Ctx } from '../context';
import { yard } from '../db/schema';
import { fieldErrors } from '../forms';

export async function getYard(ctx: Ctx): Promise<Yard | null> {
	const [row] = await ctx.db.select().from(yard).where(eq(yard.id, 1));
	return row ? toYard(row) : null;
}

/** Creates the yard profile, or replaces it. Anyone in the household may. */
export async function saveYard(ctx: Ctx, input: YardInput): Promise<Yard> {
	const result = yardInput.safeParse(input);
	if (!result.success) {
		const fields = fieldErrors(result.error);
		throw new AppError('invalid', Object.values(fields)[0], fields);
	}
	const values = { ...result.data, updatedAt: ctx.now };
	const [row] = await ctx.db
		.insert(yard)
		.values({ id: 1, ...values })
		.onConflictDoUpdate({ target: yard.id, set: values })
		.returning();
	return toYard(row);
}

/** Today where the yard is, or in UTC before there is a yard. */
export async function yardToday(ctx: Ctx): Promise<PlainDate> {
	return todayInZone(ctx.now, (await getYard(ctx))?.timeZone ?? 'UTC');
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
