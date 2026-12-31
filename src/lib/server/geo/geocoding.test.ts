import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { searchPlaces } from './geocoding';

const respond = (body: unknown, status = 200) =>
	vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

const unavailable = { name: 'AppError', code: 'unavailable' };

describe('searchPlaces', () => {
	beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('asks Open-Meteo for up to eight US places', async () => {
		const fetchFn = respond({});
		await searchPlaces('Columbia', fetchFn);

		const url = new URL(fetchFn.mock.calls[0][0] as URL);
		expect(url.origin + url.pathname).toBe('https://geocoding-api.open-meteo.com/v1/search');
		expect(Object.fromEntries(url.searchParams)).toEqual({
			name: 'Columbia',
			count: '8',
			countryCode: 'US'
		});
	});

	it('maps each result to a place', async () => {
		const fetchFn = respond({
			results: [
				{
					id: 1,
					name: 'Columbia',
					admin1: 'South Carolina',
					latitude: 34.0007,
					longitude: -81.0348,
					timezone: 'America/New_York'
				}
			]
		});
		expect(await searchPlaces('Columbia', fetchFn)).toEqual([
			{
				name: 'Columbia',
				admin1: 'South Carolina',
				latitude: 34.0007,
				longitude: -81.0348,
				timeZone: 'America/New_York'
			}
		]);
	});

	it('finds nothing when the response has no results', async () => {
		expect(await searchPlaces('Nowhere', respond({ generationtime_ms: 1 }))).toEqual([]);
	});

	it('is unavailable when the request fails', async () => {
		const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));
		await expect(searchPlaces('Columbia', fetchFn)).rejects.toMatchObject(unavailable);
	});

	it('is unavailable on a status other than 200', async () => {
		await expect(searchPlaces('Columbia', respond({}, 500))).rejects.toMatchObject(unavailable);
	});

	it('logs why, for whoever runs the server', async () => {
		const cause = new TypeError('fetch failed');
		const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(cause);
		await expect(searchPlaces('Columbia', fetchFn)).rejects.toMatchObject(unavailable);
		expect(console.error).toHaveBeenCalledWith('Place search failed:', cause);
	});

	it('gives up after five seconds', async () => {
		vi.useFakeTimers();
		const fetchFn = vi.fn<typeof fetch>(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					init!.signal!.addEventListener('abort', () => reject(new Error('aborted')));
				})
		);
		let settled = false;
		const search = searchPlaces('Columbia', fetchFn).finally(() => (settled = true));
		const outcome = expect(search).rejects.toMatchObject(unavailable);

		await vi.advanceTimersByTimeAsync(4999);
		expect(settled).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		await outcome;
	});
});
