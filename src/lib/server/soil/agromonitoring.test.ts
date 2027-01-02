import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPolygon, fetchAgroSoil } from './agromonitoring';

const columbia = { latitude: 34, longitude: -81 };
const answering = (response: () => Response) =>
	vi.fn<typeof fetch>(() => Promise.resolve(response()));

beforeEach(() => {
	vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
	vi.unstubAllEnvs();
});

describe('fetchAgroSoil', () => {
	const soil = { dt: 1805112000, t10: 285.95, moisture: 0.2, t0: 284 };

	it('turns kelvin into Celsius', async () => {
		const fetchFn = answering(() => Response.json(soil));
		const got = await fetchAgroSoil('k', 'p', fetchFn);
		expect(got.t10C).toBeCloseTo(12.8, 5);
		expect(got.at).toEqual(new Date(1805112000 * 1000));
		const url = new URL(fetchFn.mock.calls[0][0] as URL);
		expect(url.href).toBe('https://api.agromonitoring.com/agro/1.0/soil?polyid=p&appid=k');
	});

	it('takes its address from HOME_TURF_AGRO_URL when set', async () => {
		vi.stubEnv('HOME_TURF_AGRO_URL', 'http://127.0.0.1:1/agro/1.0');
		const fetchFn = answering(() => Response.json(soil));
		await fetchAgroSoil('k', 'p', fetchFn);
		expect((fetchFn.mock.calls[0][0] as URL).href).toMatch(
			/^http:\/\/127\.0\.0\.1:1\/agro\/1\.0\/soil\?/
		);
	});

	it.each([
		['a server error', () => new Response('no', { status: 500 })],
		['an answer that is not soil', () => Response.json({ message: 'no' })]
	])('says the service is not available on %s', async (_what, response) => {
		await expect(fetchAgroSoil('k', 'p', answering(response))).rejects.toMatchObject({
			code: 'unavailable'
		});
	});

	it.each([
		['the service answers with an error', answering(() => new Response('no', { status: 500 }))],
		[
			'the request itself fails',
			vi.fn<typeof fetch>((input) => {
				// What it was asked for, held where printing the whole error would show it.
				const cause = Object.assign(new Error('connect ECONNREFUSED'), {
					address: (input as URL).href
				});
				return Promise.reject(new TypeError('fetch failed', { cause }));
			})
		]
	])('keeps the key out of what it logs when %s', async (_when, fetchFn) => {
		vi.mocked(console.error).mockClear();
		await expect(fetchAgroSoil('secret-key', 'p', fetchFn)).rejects.toMatchObject({
			code: 'unavailable'
		});
		const { calls } = vi.mocked(console.error).mock;
		expect(calls).toHaveLength(1);
		expect(inspect(calls, { depth: null })).not.toContain('secret-key');
	});
});

describe('createPolygon', () => {
	it('registers a square of more than one hectare around the yard', async () => {
		const fetchFn = answering(() => Response.json({ id: 'abc' }, { status: 201 }));
		expect(await createPolygon('k', columbia, fetchFn)).toBe('abc');

		const [input, init] = fetchFn.mock.calls[0];
		const url = new URL(input as URL);
		expect(url.origin + url.pathname).toBe('https://api.agromonitoring.com/agro/1.0/polygons');
		expect(url.searchParams.get('appid')).toBe('k');
		// Without this the service refuses a square it has had before, as after a key is set again.
		expect(url.searchParams.get('duplicated')).toBe('true');
		expect(init?.method).toBe('POST');
		expect(new Headers(init?.headers).get('content-type')).toBe('application/json');

		const { geo_json } = JSON.parse(init?.body as string) as {
			geo_json: { geometry: { type: string; coordinates: [number, number][][] } };
		};
		expect(geo_json.geometry.type).toBe('Polygon');
		const [ring] = geo_json.geometry.coordinates;
		expect(ring).toHaveLength(5);
		expect(ring[4]).toEqual(ring[0]);
		const metersEast = 111_320 * Math.cos((34 * Math.PI) / 180);
		for (let i = 0; i < 4; i++) {
			const [lon, lat] = ring[i];
			const [nextLon, nextLat] = ring[i + 1];
			const side = Math.hypot((nextLon - lon) * metersEast, (nextLat - lat) * 111_320);
			expect(side).toBeCloseTo(110, 0);
		}
		const lons = ring.slice(0, 4).map(([lon]) => lon);
		const lats = ring.slice(0, 4).map(([, lat]) => lat);
		expect((Math.min(...lons) + Math.max(...lons)) / 2).toBeCloseTo(-81, 6);
		expect((Math.min(...lats) + Math.max(...lats)) / 2).toBeCloseTo(34, 6);
	});

	it('says the key was refused on a 401', async () => {
		const refused = answering(() => new Response('no', { status: 401 }));
		const expected = { code: 'unauthorized', message: 'Agromonitoring did not accept the key.' };
		await expect(createPolygon('k', columbia, refused)).rejects.toMatchObject(expected);
		await expect(fetchAgroSoil('k', 'p', refused)).rejects.toMatchObject(expected);
	});
});
