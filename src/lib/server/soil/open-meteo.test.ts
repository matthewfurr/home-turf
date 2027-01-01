import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { weatherStub } from '../testing/soil';
import { fetchSoilHistory, fetchWeather } from './open-meteo';

const place = { latitude: 34.0007, longitude: -81.0348, timeZone: 'America/New_York' };
const query = { ...place, today: '2027-03-15', pastDays: 7 as const };

/** A response holding the given local days, one hourly value to a list item. */
function hourly(days: Record<string, (number | null)[]>, rain: Record<string, number | null> = {}) {
	const time: string[] = [];
	const values: (number | null)[] = [];
	for (const [date, temperatures] of Object.entries(days)) {
		temperatures.forEach((temperature, hour) => {
			time.push(`${date}T${String(hour).padStart(2, '0')}:00`);
			values.push(temperature);
		});
	}
	return {
		hourly: { time, soil_temperature_6cm: values },
		daily: { time: Object.keys(rain), precipitation_sum: Object.values(rain) }
	};
}

const respond = (body: unknown, status = 200) =>
	vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

const unavailable = { name: 'AppError', code: 'unavailable' };

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe('fetchWeather', () => {
	it('asks Open-Meteo for the past week of soil temperature, in Celsius', async () => {
		vi.stubEnv('HOME_TURF_FORECAST_URL', undefined);
		const fetchFn = respond(hourly({}));
		await fetchWeather(query, fetchFn);

		const url = new URL(fetchFn.mock.calls[0][0] as URL);
		expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
		// No temperature_unit, so Celsius.
		expect(Object.fromEntries(url.searchParams)).toEqual({
			latitude: '34.0007',
			longitude: '-81.0348',
			hourly: 'soil_temperature_6cm',
			daily: 'precipitation_sum',
			past_days: '7',
			forecast_days: '16',
			timezone: 'America/New_York'
		});
	});

	it('gives the mean, lowest and highest of each local day before today', async () => {
		const fetchFn = respond(
			hourly({
				'2027-03-13': [10, 15],
				// The days the clocks change have 23 and 25 hours.
				'2027-03-14': [...Array<number>(22).fill(8), 31],
				'2027-03-15': [20, 20],
				'2027-03-16': [20]
			})
		);
		expect((await fetchWeather(query, fetchFn)).soil).toEqual([
			{ date: '2027-03-13', meanC: 12.5, minC: 10, maxC: 15 },
			{ date: '2027-03-14', meanC: 9, minC: 8, maxC: 31 }
		]);
		const long = respond(hourly({ '2027-03-14': [...Array<number>(24).fill(5), 30] }));
		expect((await fetchWeather(query, long)).soil).toEqual([
			{ date: '2027-03-14', meanC: 6, minC: 5, maxC: 30 }
		]);
	});

	it('ignores missing hours, and leaves out a day with none', async () => {
		const fetchFn = respond(
			hourly({ '2027-03-13': [null, null], '2027-03-14': [null, 4, null, 6] })
		);
		expect((await fetchWeather(query, fetchFn)).soil).toEqual([
			{ date: '2027-03-14', meanC: 5, minC: 4, maxC: 6 }
		]);
	});

	it('is unavailable when the request fails, and logs why', async () => {
		const cause = new TypeError('fetch failed');
		const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(cause);
		await expect(fetchWeather(query, fetchFn)).rejects.toMatchObject(unavailable);
		expect(console.error).toHaveBeenCalledWith('Soil temperature fetch failed:', cause);
	});

	it('is unavailable on a status other than 200', async () => {
		await expect(fetchWeather(query, respond(hourly({}), 500))).rejects.toMatchObject(unavailable);
	});

	it('is unavailable when the response is not what was asked for', async () => {
		await expect(fetchWeather(query, respond({ hourly: {} }))).rejects.toMatchObject(unavailable);
	});

	it('gives up after ten seconds', async () => {
		vi.useFakeTimers();
		const fetchFn = vi.fn<typeof fetch>(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					init!.signal!.addEventListener('abort', () => reject(new Error('aborted')));
				})
		);
		let settled = false;
		const days = fetchWeather(query, fetchFn).finally(() => (settled = true));
		const outcome = expect(days).rejects.toMatchObject(unavailable);

		await vi.advanceTimersByTimeAsync(9999);
		expect(settled).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		await outcome;
	});

	it('asks for 16 days ahead and the daily rain, in one request', async () => {
		const fetchFn = weatherStub();
		await fetchWeather({ ...place, today: '2027-03-15', pastDays: 7 }, fetchFn);
		expect(fetchFn).toHaveBeenCalledTimes(1);
		const url = new URL(fetchFn.mock.calls[0][0] as URL);
		expect(url.searchParams.get('forecast_days')).toBe('16');
		expect(url.searchParams.get('daily')).toBe('precipitation_sum');
		expect(url.searchParams.get('past_days')).toBe('7');
	});

	it('splits soil days into those read and those forecast, at today', async () => {
		const w = await fetchWeather({ ...place, today: '2027-03-15', pastDays: 7 }, weatherStub());
		expect(w.soil.at(-1)!.date).toBe('2027-03-14');
		expect(w.soilForecast[0].date).toBe('2027-03-15');
		expect(w.soilForecast).toHaveLength(16);
	});

	it('gives rain only for days that are over, and leaves out a day with no figure', async () => {
		const fetchFn = respond(
			hourly(
				{},
				{ '2027-03-12': 0, '2027-03-13': null, '2027-03-14': 4.5, '2027-03-15': 2, '2027-03-16': 1 }
			)
		);
		expect((await fetchWeather(query, fetchFn)).rain).toEqual([
			{ date: '2027-03-12', totalMm: 0 },
			{ date: '2027-03-14', totalMm: 4.5 }
		]);
	});
});

describe('fetchSoilHistory', () => {
	const span = { ...place, from: '2022-01-01', to: '2022-12-31' };

	it('asks the archive for a span of days', async () => {
		vi.stubEnv('HOME_TURF_HISTORY_URL', undefined);
		const fetchFn = weatherStub();
		await fetchSoilHistory(span, fetchFn);
		const url = new URL(fetchFn.mock.calls[0][0] as URL);
		expect(url.origin + url.pathname).toBe(
			'https://historical-forecast-api.open-meteo.com/v1/forecast'
		);
		expect(Object.fromEntries(url.searchParams)).toEqual({
			latitude: '34.0007',
			longitude: '-81.0348',
			hourly: 'soil_temperature_6cm',
			start_date: '2022-01-01',
			end_date: '2022-12-31',
			timezone: 'America/New_York'
		});
	});

	it('gives the mean, lowest and highest of each day', async () => {
		// The archive is asked for soil only, so its answer has no daily figures.
		const { hourly: answered } = hourly({ '2022-01-01': [4, 8], '2022-01-02': [null] });
		expect(await fetchSoilHistory(span, respond({ hourly: answered }))).toEqual([
			{ date: '2022-01-01', meanC: 6, minC: 4, maxC: 8 }
		]);
	});

	it('is unavailable when the request fails', async () => {
		await expect(fetchSoilHistory(span, respond({}, 500))).rejects.toMatchObject(unavailable);
	});
});
