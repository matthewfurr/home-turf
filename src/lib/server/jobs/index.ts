import { PgBoss } from 'pg-boss';
import { withoutValues } from '../auth/query-errors';
import { AppError, type Ctx } from '../context';
import type { Db } from '../db/index';
import { sampleAgroSoil } from '../services/agromonitoring';
import { ensureYardEvents } from '../services/events';
import { refreshMilestones } from '../services/milestones';
import { ensureSeason } from '../services/programs';
import { layOutAll } from '../services/runs';
import { backfillSoilHistory, refreshWeather } from '../services/soil';
import { yardToday } from '../services/yard';
import { onYardMoved } from '../services/yard-moved';
import type { SoilDay } from '../soil/open-meteo';

const daily = 'daily';
const soilSample = 'soil-sample';

/**
 * The day's housekeeping: this year's and next year's frost events, then the soil temperature and
 * rainfall, then the soil temperature of past years and of earlier this year if not in yet, then an
 * Agromonitoring sample if there is a key, then the milestones, from all of that, and last the runs
 * of both years, laid out on what is now known. A service that is away, or will not take the key, is
 * logged and left for the next time. Without a yard there is nothing to fetch.
 */
export async function runDaily(ctx: Ctx, fetchFn?: typeof fetch): Promise<void> {
	const year = Number((await yardToday(ctx)).slice(0, 4));
	await ensureYardEvents(ctx, year);
	await ensureYardEvents(ctx, year + 1);
	// Stays null when the weather service is away.
	let soilForecast: SoilDay[] | null = null;
	await unlessAway('Soil temperature was not refreshed:', async () => {
		soilForecast = (await refreshWeather(ctx, fetchFn))?.soilForecast ?? null;
	});
	await unlessAway('Past soil temperature was not fetched:', () =>
		backfillSoilHistory(ctx, fetchFn)
	);
	await unlessAway('The Agromonitoring sample was not taken:', () => sampleAgroSoil(ctx, fetchFn));
	await refreshMilestones(ctx, soilForecast);
	await ensureSeason(ctx, year);
	await ensureSeason(ctx, year + 1);
	await layOutAll(ctx);
}

/** Runs a fetch, and only logs it if the service it asks is away or refuses the key. */
async function unlessAway(message: string, fetching: () => Promise<unknown>): Promise<void> {
	try {
		await fetching();
	} catch (error) {
		const expected =
			error instanceof AppError && ['unavailable', 'unauthorized'].includes(error.code);
		if (!expected) throw error;
		console.error(message, error.message);
	}
}

/**
 * Starts the background jobs: `runDaily` at 11:15 UTC every day, once now, and again when the yard
 * moves. `sampleAgroSoil` also runs at 05:15 and 17:15 UTC, for the two values a day Agromonitoring
 * gives. By 11:15 UTC the day has changed everywhere from UTC-11 eastward, so yesterday's reading is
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
				console.error('The daily job failed:', withoutValues(error));
				throw error;
			}
		});
		await boss.schedule(daily, '15 11 * * *', null, { tz: 'UTC' });
		await boss.createQueue(soilSample, { policy: 'singleton', retryLimit: 3, retryDelay: 60 });
		await boss.work(soilSample, async () => {
			try {
				await sampleAgroSoil({ db, actor: { type: 'system' }, now: new Date() });
			} catch (error) {
				console.error('The soil sample job failed:', withoutValues(error));
				throw error;
			}
		});
		await boss.schedule(soilSample, '15 5,17 * * *', null, { tz: 'UTC' });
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
