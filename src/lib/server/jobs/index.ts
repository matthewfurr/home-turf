import { PgBoss } from 'pg-boss';
import { AppError, type Ctx } from '../context';
import type { Db } from '../db/index';
import { ensureYardEvents } from '../services/events';
import { backfillSoilHistory, refreshWeather } from '../services/soil';
import { yardToday } from '../services/yard';
import { onYardMoved } from '../services/yard-moved';

const daily = 'daily';

/**
 * The day's housekeeping: this year's and next year's frost events, then the soil temperature and
 * rainfall, then the past years of soil temperature if they are not in yet. The weather service
 * being away is logged and left for the next day. Without a yard there is nothing to do.
 */
export async function runDaily(ctx: Ctx, fetchFn?: typeof fetch): Promise<void> {
	const year = Number((await yardToday(ctx)).slice(0, 4));
	await ensureYardEvents(ctx, year);
	await ensureYardEvents(ctx, year + 1);
	await unlessAway('Soil temperature was not refreshed:', () => refreshWeather(ctx, fetchFn));
	await unlessAway('Past soil temperature was not fetched:', () =>
		backfillSoilHistory(ctx, fetchFn)
	);
}

/** Runs a fetch, and only logs it if the service it asks is away. */
async function unlessAway(message: string, fetching: () => Promise<unknown>): Promise<void> {
	try {
		await fetching();
	} catch (error) {
		if (!(error instanceof AppError && error.code === 'unavailable')) throw error;
		console.error(message, error.message);
	}
}

/**
 * Starts the background jobs: `runDaily` at 11:15 UTC every day, once now, and again when the yard
 * moves. By 11:15 UTC the day has changed everywhere from UTC-11 eastward, so yesterday's reading is
 * in by morning. Returns as soon as they are set up, without waiting for a run.
 */
export async function startJobs(db: Db): Promise<{ stop(): Promise<void> }> {
	// pg-boss keeps a pool of its own, on the database the app uses, in a schema of its own.
	const boss = new PgBoss({ connectionString: process.env.DATABASE_URL, max: 3 });
	// Without a listener, an error event would end the process.
	boss.on('error', (error) => console.error('Background jobs:', error));
	const stop = () => {
		onYardMoved(undefined);
		return boss.stop({ timeout: 10_000 });
	};

	try {
		await boss.start();
		// `singleton`: only one run at a time.
		await boss.createQueue(daily, { policy: 'singleton', retryLimit: 3, retryDelay: 60 });
		await boss.work(daily, async () => {
			try {
				await runDaily({ db, actor: { type: 'system' }, now: new Date() });
			} catch (error) {
				console.error('The daily job failed:', error);
				throw error;
			}
		});
		await boss.schedule(daily, '15 11 * * *', null, { tz: 'UTC' });
		// So that a new yard, or a moved one, does not wait for the next morning. Registered before
		// the first run is sent, so a yard saved while starting is seen by one or the other.
		onYardMoved(() => boss.send(daily));
		await boss.send(daily);
	} catch (error) {
		await stop();
		throw error;
	}
	return { stop };
}
