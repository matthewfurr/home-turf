import { yardInput, type Yard, type YardInput } from '#lib/schemas/yard.ts';
import type { Ctx } from '../context';
import { agromonitoring, agroSample, rainReading, soilReading, yard } from '../db/schema';
import { checkInput } from '../forms';
import { ensureYardEvents, holdYearlyEvents } from './events';
import { resetMilestones } from './milestones';
import { yardMoved } from './yard-moved';
import { getYard, lockYard, samePlace, toYard, yardToday } from './yard-read';

export { getYard, yardToday };

/**
 * Creates the yard profile, or replaces it. Anyone in the household may. A yard that is new, or has
 * moved, drops the readings of the old place and what they confirmed, and asks for its own,
 * without waiting for them.
 */
export async function saveYard(ctx: Ctx, input: YardInput): Promise<Yard> {
	const values = { ...checkInput(yardInput, input), updatedAt: ctx.now };
	const { saved, moved } = await ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		// Locked, so that readings still being written for the old place are in before they are
		// dropped.
		const before = await lockYard(inTx);
		await holdYearlyEvents(inTx);
		const moved = !before || !samePlace(before, values);
		if (moved) {
			await tx.delete(soilReading);
			await tx.delete(rainReading);
			await tx.delete(agroSample);
			// The shape registered there is of the old place.
			await tx.update(agromonitoring).set({ polygonId: null });
			await resetMilestones(inTx);
		}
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
