import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchSoilDays } from './open-meteo';

const query = {
	latitude: 34.0007,
	longitude: -81.0348,
	timeZone: 'America/New_York',
	today: '2027-03-15'
};

/** A response holding the given local days, one hourly value to a list item. */
function hourly(days: Record<string, (number | null)[]>) {
	const time: string[] = [];
	const values: (number | null)[] = [];
	for (const [date, temperatures] of Object.entries(days)) {
		temperatures.forEach((temperature, hour) => {
			time.push(`${date}T${String(hour).padStart(2, '0')}:00`);
			values.push(temperature);
		});
	}
	return { hourly: { time, soil_temperature_6cm: values } };
}

const respond = (body: unknown, status = 200) =>
	vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

const unavailable = { name: 'AppError', code: 'unavailable' };

describe('fetchSoilDays', () => {
	beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it('asks Open-Meteo for the past week of soil temperature, in Celsius', async () => {
		vi.stubEnv('HOME_TURF_FORECAST_URL', undefined);
		const fetchFn = respond(hourly({}));
		await fetchSoilDays(query, fetchFn);

		const url = new URL(fetchFn.mock.calls[0][0] as URL);
		expect(url.origin + url.pathname).toBe('https://api.open-meteo.com/v1/forecast');
		// No temperature_unit, so Celsius.
		expect(Object.fromEntries(url.searchParams)).toEqual({
			latitude: '34.0007',
			longitude: '-81.0348',
			hourly: 'soil_temperature_6cm',
			past_days: '7',
			forecast_days: '1',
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
		expect(await fetchSoilDays(query, fetchFn)).toEqual([
			{ date: '2027-03-13', meanC: 12.5, minC: 10, maxC: 15 },
			{ date: '2027-03-14', meanC: 9, minC: 8, maxC: 31 }
		]);
		const long = respond(hourly({ '2027-03-14': [...Array<number>(24).fill(5), 30] }));
		expect(await fetchSoilDays(query, long)).toEqual([
			{ date: '2027-03-14', meanC: 6, minC: 5, maxC: 30 }
		]);
	});

	it('ignores missing hours, and leaves out a day with none', async () => {
		const fetchFn = respond(
			hourly({ '2027-03-13': [null, null], '2027-03-14': [null, 4, null, 6] })
		);
		expect(await fetchSoilDays(query, fetchFn)).toEqual([
			{ date: '2027-03-14', meanC: 5, minC: 4, maxC: 6 }
		]);
	});

	it('is unavailable when the request fails, and logs why', async () => {
		const cause = new TypeError('fetch failed');
		const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(cause);
		await expect(fetchSoilDays(query, fetchFn)).rejects.toMatchObject(unavailable);
		expect(console.error).toHaveBeenCalledWith('Soil temperature fetch failed:', cause);
	});

	it('is unavailable on a status other than 200', async () => {
		await expect(fetchSoilDays(query, respond(hourly({}), 500))).rejects.toMatchObject(unavailable);
	});

	it('is unavailable when the response is not what was asked for', async () => {
		await expect(fetchSoilDays(query, respond({ hourly: {} }))).rejects.toMatchObject(unavailable);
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
		const days = fetchSoilDays(query, fetchFn).finally(() => (settled = true));
		const outcome = expect(days).rejects.toMatchObject(unavailable);

		await vi.advanceTimersByTimeAsync(9999);
		expect(settled).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		await outcome;
	});
});
