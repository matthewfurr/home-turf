/**
 * The household's Agromonitoring account, and the soil temperature read with it. The key stays on the
 * server: pages are only told whether there is one.
 */
import { eq, sql } from 'drizzle-orm';
import { todayInZone } from '../../dates';
import { agroKeyInput } from '../../schemas/soil';
import type { Yard } from '../../schemas/yard';
import { AppError, requireOwner, type Ctx } from '../context';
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

/** What the service gave: the outline's id, if it got that far, and then a sample or what failed. */
type Answer = {
	polygonId: string | null;
	sample?: { at: Date; t10C: number };
	error?: AppError;
};

/** Registers the yard if it has not been, and takes one soil temperature. Nothing is written. */
async function ask(
	key: string,
	known: string | null,
	place: Yard,
	fetchFn?: typeof fetch
): Promise<Answer> {
	let polygonId = known;
	try {
		polygonId ??= await createPolygon(key, place, fetchFn);
		return { polygonId, sample: await fetchAgroSoil(key, polygonId, fetchFn) };
	} catch (error) {
		if (!(error instanceof AppError)) throw error;
		return { polygonId, error };
	}
}

/**
 * Stores what came back, and makes the figure for the sample's day, in the yard's time zone, out of
 * all that day's samples. Nothing is stored if the yard, the key or the outline it was asked with
 * (`known`) has changed meanwhile. Says whether a sample was stored.
 */
async function keep(
	ctx: Ctx,
	place: Yard,
	key: string,
	known: string | null,
	{ polygonId, sample }: Answer
): Promise<boolean> {
	let stored = false;
	await writeFor(ctx, place, async (inTx) => {
		const now = await getAccount(inTx);
		if (now?.apiKey !== key || now.polygonId !== known) return;
		if (polygonId !== known) {
			await inTx.db.update(agromonitoring).set({ polygonId, updatedAt: ctx.now });
		}
		if (!sample) return;
		// The service gives the same sample until it has a newer one.
		await inTx.db.insert(agroSample).values(sample).onConflictDoNothing();

		const date = todayInZone(sample.at, place.timeZone);
		const [day] = await inTx.db
			.select({
				meanC: sql<number>`avg(${agroSample.t10C})`,
				minC: sql<number>`min(${agroSample.t10C})`,
				maxC: sql<number>`max(${agroSample.t10C})`
			})
			.from(agroSample)
			.where(sql`(${agroSample.at} at time zone ${place.timeZone})::date = ${date}::date`);
		await storeSoil(inTx, [{ date, ...day }], AGRO_DEPTH_CM, 'agromonitoring');
		stored = true;
	});
	return stored;
}

const refused = 'Agromonitoring did not accept that key.';

/**
 * Sets the key, or with `null` or a blank removes it along with everything read with it. Only the
 * owner may. A new key is tried at once by taking a sample with it: one the service refuses is not
 * saved, and any earlier key stays. One that cannot be tried, because the service is away, is saved
 * all the same. `sampled` says whether a reading was stored.
 */
export async function saveAgroKey(
	ctx: Ctx,
	key: string | null,
	fetchFn?: typeof fetch
): Promise<{ sampled: boolean }> {
	requireOwner(ctx);
	const apiKey = checkInput(agroKeyInput, key ?? '');
	if (!apiKey) {
		await removeKey(ctx);
		return { sampled: false };
	}

	const account = await getAccount(ctx);
	const profile = await getYard(ctx);
	// A polygon belongs to the account it was made with, so a new key needs a new one.
	const known = account?.apiKey === apiKey ? account.polygonId : null;
	const answer = profile && (await ask(apiKey, known, profile, fetchFn));
	if (answer?.error?.code === 'unauthorized') {
		throw new AppError('invalid', refused, { key: refused });
	}
	if (answer?.error && answer.error.code !== 'unavailable') throw answer.error;

	await ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		await lockYard(inTx);
		const polygonId = (await getAccount(inTx))?.apiKey === apiKey ? undefined : null;
		const values = { apiKey, polygonId, updatedAt: ctx.now };
		await tx
			.insert(agromonitoring)
			.values({ id: 1, ...values })
			.onConflictDoUpdate({ target: agromonitoring.id, set: values });
	});
	return { sampled: answer ? await keep(ctx, profile, apiKey, known, answer) : false };
}

async function removeKey(ctx: Ctx): Promise<void> {
	await ctx.db.transaction(async (tx) => {
		// A sample being stored holds this lock, so it is in before the readings are dropped.
		await lockYard({ ...ctx, db: tx });
		await tx.delete(agromonitoring);
		await tx.delete(agroSample);
		await tx.delete(soilReading).where(eq(soilReading.source, 'agromonitoring'));
	});
}

/**
 * Takes one soil temperature from Agromonitoring with the key that is set. The yard is registered
 * there first if it has not been. False without a key or a yard, and when either changed while the
 * service was answering, which stores nothing of what came back.
 */
export async function sampleAgroSoil(ctx: Ctx, fetchFn?: typeof fetch): Promise<boolean> {
	const account = await getAccount(ctx);
	const profile = await getYard(ctx);
	if (!account || !profile) return false;

	const answer = await ask(account.apiKey, account.polygonId, profile, fetchFn);
	// Kept even when the soil request then failed, so that the next sample does not register again.
	const stored = await keep(ctx, profile, account.apiKey, account.polygonId, answer);
	if (answer.error) throw answer.error;
	return stored;
}
