/**
 * The household's Agromonitoring account, and the soil temperature read with it. The key stays on the
 * server: pages are only told whether there is one.
 */
import { eq, sql } from 'drizzle-orm';
import { todayInZone } from '../../dates';
import { agroKeyInput } from '../../schemas/soil';
import { requireOwner, type Ctx } from '../context';
import { agromonitoring, agroSample, soilReading } from '../db/schema';
import { checkInput } from '../forms';
import { createPolygon, fetchAgroSoil } from '../soil/agromonitoring';
import { storeSoil, writeFor } from './soil';
import { getYard, lockYard } from './yard-read';

const AGRO_DEPTH_CM = 10;

async function getAccount(ctx: Ctx) {
	const [row] = await ctx.db.select().from(agromonitoring).where(eq(agromonitoring.id, 1));
	return row;
}

export async function agroStatus(ctx: Ctx): Promise<{ hasKey: boolean }> {
	return { hasKey: Boolean(await getAccount(ctx)) };
}

/**
 * Sets the key, or with `null` or a blank removes it along with everything read with it. Only the
 * owner may.
 */
export async function saveAgroKey(ctx: Ctx, key: string | null): Promise<void> {
	requireOwner(ctx);
	const apiKey = checkInput(agroKeyInput, key ?? '');
	await ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		// A sample being stored holds this lock, so it is in before the readings are dropped.
		await lockYard(inTx);
		if (!apiKey) {
			await tx.delete(agromonitoring);
			await tx.delete(agroSample);
			await tx.delete(soilReading).where(eq(soilReading.source, 'agromonitoring'));
			return;
		}
		// A polygon belongs to the account it was made with, so a new key needs a new one.
		const polygonId = (await getAccount(inTx))?.apiKey === apiKey ? undefined : null;
		const values = { apiKey, polygonId, updatedAt: ctx.now };
		await tx
			.insert(agromonitoring)
			.values({ id: 1, ...values })
			.onConflictDoUpdate({ target: agromonitoring.id, set: values });
	});
}

/**
 * Takes one soil temperature from Agromonitoring, and makes the figure for its day, in the yard's
 * time zone, out of all that day's samples. The yard is registered there first if it has not been.
 * False without a key or a yard, and when either changed while the service was answering, which
 * stores nothing of what came back.
 */
export async function sampleAgroSoil(ctx: Ctx, fetchFn?: typeof fetch): Promise<boolean> {
	const account = await getAccount(ctx);
	const profile = await getYard(ctx);
	if (!account || !profile) return false;
	const key = account.apiKey;

	let { polygonId } = account;
	if (!polygonId) {
		const made = await createPolygon(key, profile, fetchFn);
		let kept = false;
		await writeFor(ctx, profile, async (inTx) => {
			if ((await getAccount(inTx))?.apiKey !== key) return;
			await inTx.db.update(agromonitoring).set({ polygonId: made, updatedAt: ctx.now });
			kept = true;
		});
		if (!kept) return false;
		polygonId = made;
	}

	const sample = await fetchAgroSoil(key, polygonId, fetchFn);
	let stored = false;
	await writeFor(ctx, profile, async (inTx) => {
		const now = await getAccount(inTx);
		if (now?.apiKey !== key || now.polygonId !== polygonId) return;
		// The service gives the same sample until it has a newer one.
		await inTx.db.insert(agroSample).values(sample).onConflictDoNothing();

		const date = todayInZone(sample.at, profile.timeZone);
		const [day] = await inTx.db
			.select({
				meanC: sql<number>`avg(${agroSample.t10C})`,
				minC: sql<number>`min(${agroSample.t10C})`,
				maxC: sql<number>`max(${agroSample.t10C})`
			})
			.from(agroSample)
			.where(sql`(${agroSample.at} at time zone ${profile.timeZone})::date = ${date}::date`);
		await storeSoil(inTx, [{ date, ...day }], AGRO_DEPTH_CM, 'agromonitoring');
		stored = true;
	});
	return stored;
}
