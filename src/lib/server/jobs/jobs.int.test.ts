import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '../context';
import { event } from '../db/schema';
import { listEvents } from '../services/events';
import { latestSoil } from '../services/soil';
import { saveYard } from '../services/yard';
import { setupTestDb } from '../testing/db';
import { forecast, soilDown, soilStub } from '../testing/soil';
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
		const fetchFn = soilStub();
		await runDaily(t.ctx(system), fetchFn);
		expect(fetchFn).not.toHaveBeenCalled();
		expect(await t.db.$count(event)).toBe(0);
	});

	it("creates next year's frost events even when soil fetch fails", async () => {
		await saveYard(t.ctx(), yard);
		await t.db.delete(event); // Saving the yard made some; this is about the job's own.
		await runDaily(t.ctx(system, newYearsEve), soilDown());
		expect((await listEvents(t.ctx(), year2028)).length).toBe(2);
		expect(console.error).toHaveBeenCalledWith(
			'Soil temperature was not refreshed:',
			'Soil temperature is not available right now.'
		);
	});

	it('stores soil readings', async () => {
		await runDaily(t.ctx(system), soilStub());
		expect((await latestSoil(t.ctx()))?.date).toBe('2027-03-14');
	});

	it('fails on anything but the soil service being away, so the job is tried again', async () => {
		await t.db.execute(sql`alter table soil_reading rename to soil_reading_away`);
		try {
			await expect(runDaily(t.ctx(system), soilStub())).rejects.toThrow();
		} finally {
			await t.db.execute(sql`alter table soil_reading_away rename to soil_reading`);
		}
	});
});

describe('startJobs', () => {
	it('schedules the daily job, runs it once straight away, and stops', async () => {
		const server = createServer((_request, response) => {
			response.end(JSON.stringify(forecast()));
		});
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const { port } = server.address() as AddressInfo;
		const [{ name }] = await t.db.execute<{ name: string }>(sql`select current_database() as name`);
		const url = new URL(process.env.TEST_DATABASE_URL!);
		url.pathname = `/${name}`;
		vi.stubEnv('DATABASE_URL', url.href);
		vi.stubEnv('HOME_TURF_FORECAST_URL', `http://127.0.0.1:${port}/v1/forecast`);
		await t.db.delete(event);

		const jobs = await startJobs(t.db);
		try {
			const schedules = await t.db.execute(sql`select name, cron, timezone from pgboss.schedule`);
			expect([...schedules]).toEqual([{ name: 'daily', cron: '15 5 * * *', timezone: 'UTC' }]);
			const [queue] = await t.db.execute(
				sql`select policy, retry_limit from pgboss.queue where name = 'daily'`
			);
			expect(queue).toEqual({ policy: 'singleton', retry_limit: 3 });
			await vi.waitFor(
				async () => {
					const [job] = await t.db.execute(sql`select state from pgboss.job where name = 'daily'`);
					expect(job?.state).toBe('completed');
				},
				{ timeout: 10_000, interval: 100 }
			);
			// The run itself: the frost events of this year and next.
			expect(await t.db.$count(event)).toBe(4);
		} finally {
			await jobs.stop();
			server.close();
			vi.unstubAllEnvs();
		}
	}, 30_000);
});
