import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import { eq, sql } from 'drizzle-orm';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../../dates';
import type { Actor } from '../context';
import { agroSample, event, programRun, yard as yardTable } from '../db/schema';
import { saveAgroKey } from '../services/agromonitoring';
import { getEvent, listEvents } from '../services/events';
import { ensureMilestone } from '../services/milestones';
import { createProgram } from '../services/programs';
import { latestSoil, storeSoil } from '../services/soil';
import { saveYard } from '../services/yard';
import { setupTestDb } from '../testing/db';
import { testModule } from '../testing/engine-module';
import { agroStub, forecast, weatherDown, weatherStub } from '../testing/soil';
import { runDaily, startJobs } from './index';

const yard = {
	name: 'Home',
	placeName: 'Columbia, South Carolina',
	latitude: 34.0,
	longitude: -81.03,
	timeZone: 'America/New_York',
	hardinessZone: '8b',
	lastSpringFrost: '03-20',
	firstFallFrost: '11-10'
};
const system: Actor = { type: 'system' };
const newYearsEve = new Date('2027-12-31T15:00:00Z');
const year2028 = { from: '2028-01-01', to: '2028-12-31' };

let t: Awaited<ReturnType<typeof setupTestDb>>;

beforeAll(async () => {
	t = await setupTestDb();
});
afterAll(async () => {
	await t?.drop();
});
beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('runDaily', () => {
	it('does nothing before there is a yard', async () => {
		const fetchFn = weatherStub();
		await runDaily(t.ctx(system), fetchFn);
		expect(fetchFn).not.toHaveBeenCalled();
		expect(await t.db.$count(event)).toBe(0);
	});

	it("creates next year's frost events even when soil fetch fails", async () => {
		await saveYard(t.ctx(), yard);
		await t.db.delete(event); // Saving the yard made some; this is about the job's own.
		await runDaily(t.ctx(system, newYearsEve), weatherDown());
		expect((await listEvents(t.ctx(), year2028)).length).toBe(2);
		expect(console.error).toHaveBeenCalledWith(
			'Soil temperature was not refreshed:',
			'Soil temperature is not available right now.'
		);
		// The one failure does not keep the other from being tried.
		expect(console.error).toHaveBeenCalledWith(
			'Past soil temperature was not fetched:',
			'Soil temperature is not available right now.'
		);
	});

	it('stores soil readings', async () => {
		await runDaily(t.ctx(system), weatherStub());
		expect((await latestSoil(t.ctx()))?.date).toBe('2027-03-14');
	});

	/** Stores cold days from January 1, then warm ones, so that the year is whole. */
	const readings = (warm: string[]) =>
		storeSoil(
			t.ctx(),
			Array.from({ length: 73 }, (_, i) => {
				const date = addDays('2027-01-01', i);
				const meanC = warm.includes(date) ? 13 : 10;
				return { date, meanC, minC: meanC, maxC: meanC };
			})
		);

	it('confirms a milestone from the stored readings when the weather is away', async () => {
		await readings(['2027-03-12', '2027-03-13', '2027-03-14']);
		const watch = { measure: 'soil_temp', direction: 'rises', value: 12.8 } as const;
		const { id } = await ensureMilestone(t.ctx(), watch, 2027, '05-01');
		expect(await getEvent(t.ctx(), id)).toMatchObject({ actualStart: null });

		await runDaily(t.ctx(system), weatherDown());
		expect(await getEvent(t.ctx(), id)).toMatchObject({
			actualStart: '2027-03-12',
			actualBy: 'engine'
		});
		await t.db.delete(event).where(eq(event.id, id));
	});

	it('hands the forecast it fetched to the milestones', async () => {
		await readings([]);
		const watch = { measure: 'soil_temp', direction: 'rises', value: 18 } as const;
		const { id } = await ensureMilestone(t.ctx(), watch, 2027, '05-01');
		// Cold up to yesterday, warm from today on: only the forecast shows it.
		const answer = forecast({ soilC: 10 });
		answer.hourly.soil_temperature_6cm = answer.hourly.time.map((at) =>
			at < '2027-03-15' ? 10 : 20
		);
		await runDaily(t.ctx(system), () => Promise.resolve(Response.json(answer)));
		expect(await getEvent(t.ctx(), id)).toMatchObject({
			expectedStart: '2027-03-15',
			expectedBy: 'forecast',
			actualStart: null
		});
		await t.db.delete(event).where(eq(event.id, id));
	});

	it('takes one Agromonitoring sample when a key is set, and a refused key fails nothing', async () => {
		await saveAgroKey(t.ctx(), 'k', agroStub({ status: 503 }));
		try {
			const weather = weatherStub();
			const agro = agroStub();
			const both = vi.fn<typeof fetch>((input, init) =>
				(new URL(input as URL).pathname.startsWith('/agro/') ? agro : weather)(input, init)
			);
			await runDaily(t.ctx(system), both);
			expect(agro).toHaveBeenCalledTimes(2); // The polygon, then the soil.
			expect(await t.db.$count(agroSample)).toBe(1);

			const refused = agroStub({ status: 401 });
			await runDaily(t.ctx(system), (input, init) =>
				(new URL(input as URL).pathname.startsWith('/agro/') ? refused : weather)(input, init)
			);
			expect(console.error).toHaveBeenCalledWith(
				'The Agromonitoring sample was not taken:',
				'Agromonitoring did not accept the key.'
			);
		} finally {
			await saveAgroKey(t.ctx(), null);
		}
	});

	it("makes this year's and next year's runs of a program", async () => {
		const { registry } = testModule();
		const made = await createProgram(t.ctx(), { module: 'test', name: 'Lawn' }, registry);
		await t.db.delete(programRun); // Creating it made them; this is about the job's own.
		await runDaily(t.ctx(system), weatherStub());
		const runs = await t.db.select().from(programRun).orderBy(programRun.season);
		expect(runs.map((run) => [run.programId, run.season])).toEqual([
			[made.id, 2027],
			[made.id, 2028]
		]);
	});

	it('fails on anything but the soil service being away, so the job is tried again', async () => {
		await t.db.execute(sql`alter table soil_reading rename to soil_reading_away`);
		try {
			await expect(runDaily(t.ctx(system), weatherStub())).rejects.toThrow();
		} finally {
			await t.db.execute(sql`alter table soil_reading_away rename to soil_reading`);
		}
	});
});

describe('startJobs', () => {
	/** Stands in for Open-Meteo, counting what it is asked. */
	let requests = 0;
	let status = 200;
	const server = createServer((_request, response) => {
		requests++;
		response.statusCode = status;
		response.end(JSON.stringify(forecast()));
	});

	beforeAll(async () => {
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as AddressInfo;
		vi.stubEnv('DATABASE_URL', t.url);
		vi.stubEnv('HOME_TURF_FORECAST_URL', `http://127.0.0.1:${port}/v1/forecast`);
		vi.stubEnv('HOME_TURF_HISTORY_URL', `http://127.0.0.1:${port}/v1/history`);
	});
	afterAll(() => {
		server.close();
		vi.unstubAllEnvs();
	});

	const jobStates = async () => {
		const rows = await t.db.execute<{ state: string }>(
			sql`select state from pgboss.job where name = 'daily'`
		);
		return rows.map((row) => row.state);
	};
	/** Waits for so many runs, all of them done. */
	const completed = (runs: number) =>
		vi.waitFor(async () => expect(await jobStates()).toEqual(Array(runs).fill('completed')), {
			timeout: 10_000,
			interval: 100
		});

	it('schedules the daily job, runs it at once and when the yard moves, and stops', async () => {
		await t.db.delete(event);
		const jobs = await startJobs(t.db);
		try {
			const schedules = await t.db.execute(
				sql`select name, cron, timezone from pgboss.schedule order by name`
			);
			expect([...schedules]).toEqual([
				{ name: 'daily', cron: '15 11 * * *', timezone: 'UTC' },
				{ name: 'soil-sample', cron: '15 5,17 * * *', timezone: 'UTC' }
			]);
			const [queue] = await t.db.execute(
				sql`select policy, retry_limit from pgboss.queue where name = 'daily'`
			);
			expect(queue).toEqual({ policy: 'singleton', retry_limit: 3 });
			// The run itself: the frost events of this year and next.
			await completed(1);
			expect(await t.db.$count(event)).toBe(4);

			// A new yard is fetched for at once, and a weather service that fails changes nothing.
			requests = 0;
			status = 500;
			await t.db.delete(yardTable);
			await saveYard(t.ctx(), yard);
			await completed(2);
			// The forecast, and the first of the past years.
			expect(requests).toBe(2);
		} finally {
			await jobs.stop();
		}

		// With the jobs stopped, a move asks for nothing, quietly.
		vi.mocked(console.error).mockClear();
		await saveYard(t.ctx(), { ...yard, latitude: 35 });
		expect(await jobStates()).toHaveLength(2);
		expect(console.error).not.toHaveBeenCalled();
	}, 30_000);

	it('logs a job that fails without the values of its query', async () => {
		vi.mocked(console.error).mockClear();
		// Both jobs ask for the key's row, by its id.
		await t.db.execute(sql`alter table agromonitoring rename to agromonitoring_away`);
		const jobs = await startJobs(t.db);
		const sender = new PgBoss(t.url);
		try {
			await sender.start();
			await sender.send('soil-sample');
			for (const message of ['The daily job failed:', 'The soil sample job failed:']) {
				const logged = await vi.waitFor(
					() => {
						const call = vi.mocked(console.error).mock.calls.find(([first]) => first === message);
						expect(call).toBeDefined();
						return inspect(call, { depth: null });
					},
					{ timeout: 10_000, interval: 100 }
				);
				expect(logged).toContain('Failed query: select');
				expect(logged).not.toContain('params');
			}
		} finally {
			await sender.stop();
			await jobs.stop();
			await t.db.execute(sql`alter table agromonitoring_away rename to agromonitoring`);
		}
	}, 30_000);
});
