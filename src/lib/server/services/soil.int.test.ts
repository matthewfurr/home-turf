import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '../../dates';
import { rainReading, soilReading } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { forecast, weatherDown, weatherStub } from '../testing/soil';
import { listRain, storeRain } from './rain';
import { backfillSoilHistory, latestSoil, listSoil, refreshWeather, SOIL_DEPTH_CM } from './soil';
import { saveYard } from './yard';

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

let t: Awaited<ReturnType<typeof setupTestDb>>;

beforeAll(async () => {
	t = await setupTestDb();
});
afterAll(async () => {
	await t?.drop();
});
/** Open-Meteo's archive, answering with a noon reading for the first and last day asked for. */
const historyStub = () =>
	vi.fn<typeof fetch>((input) => {
		const { searchParams } = new URL(input as URL);
		const days = [searchParams.get('start_date'), searchParams.get('end_date')];
		return Promise.resolve(
			Response.json({
				hourly: { time: days.map((day) => `${day}T12:00`), soil_temperature_6cm: [5, 7] }
			})
		);
	});

beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('soil temperature', () => {
	it('no yard yet: refresh stores nothing and does not throw', async () => {
		const fetchFn = weatherStub();
		expect(await refreshWeather(t.ctx(), fetchFn)).toBeNull();
		expect(await backfillSoilHistory(t.ctx(), fetchFn)).toBe(0);
		expect(fetchFn).not.toHaveBeenCalled();
		expect(await latestSoil(t.ctx())).toBeNull();
	});

	it('stores the days before today, once each, and gives the forecast back unstored', async () => {
		await saveYard(t.ctx(), yard);
		const fetchFn = weatherStub({ soilC: 10 });
		const got = await refreshWeather(t.ctx(), fetchFn);
		expect(got?.soilForecast).toHaveLength(16);
		expect(got?.soilForecast[0]).toMatchObject({ date: '2027-03-15', meanC: 10 });
		const url = new URL(fetchFn.mock.calls[0][0] as URL);
		expect(url.searchParams.get('latitude')).toBe('34');
		expect(url.searchParams.get('longitude')).toBe('-81.03');
		expect(url.searchParams.get('timezone')).toBe('America/New_York');

		const later = new Date('2027-03-15T20:00:00Z');
		await refreshWeather(t.ctx(undefined, later), weatherStub({ soilC: 12, rainMm: 2 }));
		expect(await t.db.$count(soilReading)).toBe(8);
		expect(await t.db.$count(rainReading)).toBe(8);
		expect(await listRain(t.ctx(), { from: '2027-03-14', to: '2027-03-15' })).toEqual([
			{ date: '2027-03-14', totalMm: 2 }
		]);
		expect(await latestSoil(t.ctx())).toEqual({
			date: '2027-03-14',
			meanC: 12,
			minC: 12,
			maxC: 12,
			source: 'open-meteo'
		});
		const [row] = await t.db.select().from(soilReading).limit(1);
		expect(row).toMatchObject({ depthCm: SOIL_DEPTH_CM, source: 'open-meteo', fetchedAt: later });
	});

	it("takes today from the yard's time zone", async () => {
		// Still 14 March in New York, so that day is not over.
		const night = new Date('2027-03-15T02:00:00Z');
		const got = await refreshWeather(t.ctx(undefined, night), weatherStub());
		expect(got?.soilForecast[0].date).toBe('2027-03-14');
		expect(await t.db.$count(soilReading, eq(soilReading.fetchedAt, night))).toBe(7);
		expect(await t.db.$count(rainReading, eq(rainReading.fetchedAt, night))).toBe(7);
	});

	it('asks for 92 days the first time and 7 after that', async () => {
		await t.db.delete(rainReading);
		const fetchFn = weatherStub();
		await refreshWeather(t.ctx(), fetchFn);
		await refreshWeather(t.ctx(), fetchFn);
		expect(
			fetchFn.mock.calls.map(([url]) => new URL(url as URL).searchParams.get('past_days'))
		).toEqual(['92', '7']);
	});

	it('lists a range of days, the earliest first', async () => {
		const days = await listSoil(t.ctx(), { from: '2027-03-12', to: '2027-03-13' });
		expect(days.map((day) => day.date)).toEqual(['2027-03-12', '2027-03-13']);
		await expect(listSoil(t.ctx(), { from: '2027-03-12', to: 'soon' })).rejects.toMatchObject({
			code: 'invalid'
		});
	});

	it('an outage keeps the last reading', async () => {
		await expect(refreshWeather(t.ctx(), weatherDown())).rejects.toMatchObject({
			code: 'unavailable'
		});
		expect((await latestSoil(t.ctx()))?.date).toBe('2027-03-14');
	});
});

describe('past soil temperature', () => {
	const stored = () => t.db.$count(soilReading);

	it('stores no year when one of them cannot be fetched', async () => {
		const before = await stored();
		const fetchFn = historyStub();
		fetchFn
			.mockImplementationOnce(historyStub())
			.mockImplementationOnce(() => Promise.reject(new TypeError('fetch failed')));
		await expect(backfillSoilHistory(t.ctx(), fetchFn)).rejects.toMatchObject({
			code: 'unavailable'
		});
		expect(await stored()).toBe(before);
	});

	it('fetches five past years and the start of this one, once', async () => {
		const fetchFn = historyStub();
		expect(await backfillSoilHistory(t.ctx(), fetchFn)).toBe(12);
		expect(
			fetchFn.mock.calls.map(([input]) => {
				const { searchParams } = new URL(input as URL);
				return [searchParams.get('start_date'), searchParams.get('end_date')];
			})
		).toEqual([
			...[2022, 2023, 2024, 2025, 2026].map((year) => [`${year}-01-01`, `${year}-12-31`]),
			['2027-01-01', '2027-03-06']
		]);
		// What was just stored is old enough, and far enough back, to stop a second round.
		expect(await backfillSoilHistory(t.ctx(), fetchFn)).toBe(0);
		expect(fetchFn).toHaveBeenCalledTimes(6);
	});

	it('stores a day once when two answers give it', async () => {
		await t.db.delete(soilReading);
		const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(forecast())));
		expect(await backfillSoilHistory(t.ctx(), fetchFn)).toBe(24);
		expect(fetchFn).toHaveBeenCalledTimes(6);
		expect(await stored()).toBe(24);
	});

	it.each([
		{ age: 400, requests: 6 },
		// Only this year, which has nothing stored.
		{ age: 401, requests: 1 }
	])('with a reading $age days old, makes $requests requests', async ({ age, requests }) => {
		await t.db.delete(soilReading);
		await t.db.insert(soilReading).values({
			date: addDays('2027-03-15', -age),
			depthCm: SOIL_DEPTH_CM,
			source: 'open-meteo',
			meanC: 10,
			minC: 9,
			maxC: 11,
			fetchedAt: t.ctx().now
		});
		const fetchFn = historyStub();
		await backfillSoilHistory(t.ctx(), fetchFn);
		expect(fetchFn).toHaveBeenCalledTimes(requests);
	});
});

describe('earlier this year', () => {
	const reading = (date: string) => ({
		date,
		depthCm: SOIL_DEPTH_CM,
		source: 'open-meteo' as const,
		meanC: 10,
		minC: 9,
		maxC: 11,
		fetchedAt: t.ctx().now
	});
	/** Stores the past years' mark and this year from a day on, and says what the backfill asked. */
	async function asked(firstOfYear: string, now?: Date) {
		await saveYard(t.ctx(), yard);
		await t.db.delete(soilReading);
		await t.db.insert(soilReading).values([reading('2025-06-01'), reading(firstOfYear)]);
		const fetchFn = historyStub();
		await backfillSoilHistory(t.ctx(undefined, now), fetchFn);
		return fetchFn.mock.calls.map(([input]) => {
			const { searchParams } = new URL(input as URL);
			return [searchParams.get('start_date'), searchParams.get('end_date')];
		});
	}

	it('asks once for January 1 up to the first day stored', async () => {
		expect(await asked('2027-02-01')).toEqual([['2027-01-01', '2027-01-31']]);
		expect((await listSoil(t.ctx(), { from: '2027-01-01', to: '2027-01-31' }))[0].date).toBe(
			'2027-01-01'
		);
	});

	it('asks for nothing when the readings reach January 1', async () => {
		expect(await asked('2027-01-01')).toEqual([]);
	});

	it('asks for nothing of this year on January 1', async () => {
		expect(await asked('2026-12-31', new Date('2027-01-01T16:00:00Z'))).toEqual([]);
	});
});

/** Open-Meteo answering only after the yard has been put somewhere else. */
const movingStub = (answer: typeof fetch) =>
	vi.fn<typeof fetch>(async (input, init) => {
		await saveYard(t.ctx(), { ...yard, latitude: 35 });
		return answer(input, init);
	});

describe('after a gap in the readings', () => {
	it.each([
		{ age: 1, pastDays: '7' },
		{ age: 7, pastDays: '7' },
		{ age: 8, pastDays: '92' },
		{ age: 10, pastDays: '92' }
	])('with the newest rain $age days old, asks for $pastDays days', async ({ age, pastDays }) => {
		await t.db.delete(rainReading);
		await storeRain(t.ctx(), [
			{ date: addDays('2027-03-15', -30), totalMm: 1 },
			{ date: addDays('2027-03-15', -age), totalMm: 1 }
		]);
		const fetchFn = weatherStub();
		await refreshWeather(t.ctx(), fetchFn);
		expect(new URL(fetchFn.mock.calls[0][0] as URL).searchParams.get('past_days')).toBe(pastDays);
	});
});

describe('when the yard moves during a fetch', () => {
	beforeEach(async () => {
		await saveYard(t.ctx(), yard);
		await t.db.delete(soilReading);
		await t.db.delete(rainReading);
	});

	it('stores no soil or rain of the old place, and gives no forecast', async () => {
		expect(await refreshWeather(t.ctx(), movingStub(weatherStub({ rainMm: 2 })))).toBeNull();
		expect(await t.db.$count(soilReading)).toBe(0);
		expect(await t.db.$count(rainReading)).toBe(0);
	});

	it('stores no past years of the old place', async () => {
		expect(await backfillSoilHistory(t.ctx(), movingStub(historyStub()))).toBe(0);
		expect(await t.db.$count(soilReading)).toBe(0);
	});
});
