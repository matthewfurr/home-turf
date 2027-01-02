/**
 * Agromonitoring, which reads soil temperature for a field outline registered with it. Its key goes
 * in the address, so no address is ever logged.
 */
import { z } from 'zod';
import { AppError } from '../context';

const agromonitoring = 'https://api.agromonitoring.com/agro/1.0';

// The service takes no outline under a hectare: a square this wide is 1.21.
const SIDE_M = 110;
const METERS_PER_DEGREE = 111_320;

const polygonResponse = z.object({ id: z.string().min(1) });

// `dt` is in Unix seconds and `t10`, the temperature 10 cm down, in kelvin.
const soilResponse = z.object({ dt: z.number(), t10: z.number() });

/** Registers a square centered on the point, and returns the id the service gives it. */
export async function createPolygon(
	key: string,
	at: { latitude: number; longitude: number },
	fetchFn: typeof fetch = fetch
): Promise<string> {
	const north = SIDE_M / 2 / METERS_PER_DEGREE;
	const east = north / Math.cos((at.latitude * Math.PI) / 180);
	const corner = (x: number, y: number) => [at.longitude + x * east, at.latitude + y * north];
	const ring = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1)];

	// The service otherwise refuses a square it already has, which it does after a key is removed
	// and set again, or a yard is moved back.
	const { id } = await ask(
		'polygons',
		{ appid: key, duplicated: 'true' },
		polygonResponse,
		fetchFn,
		{
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				name: 'Home Turf yard',
				geo_json: {
					type: 'Feature',
					properties: {},
					geometry: { type: 'Polygon', coordinates: [ring] }
				}
			})
		}
	);
	return id;
}

/** The newest soil temperature of a registered outline, in Celsius, and the time it is for. */
export async function fetchAgroSoil(
	key: string,
	polygonId: string,
	fetchFn: typeof fetch = fetch
): Promise<{ at: Date; t10C: number }> {
	const { dt, t10 } = await ask('soil', { polyid: polygonId, appid: key }, soilResponse, fetchFn);
	return { at: new Date(dt * 1000), t10C: t10 - 273.15 };
}

async function ask<T>(
	path: string,
	params: Record<string, string>,
	schema: z.ZodType<T>,
	fetchFn: typeof fetch,
	init?: RequestInit
): Promise<T> {
	// The variable is for the end-to-end tests, which answer from a stub of their own.
	const url = new URL(`${process.env.HOME_TURF_AGRO_URL ?? agromonitoring}/${path}`);
	url.search = new URLSearchParams(params).toString();

	const timeout = new AbortController();
	const timer = setTimeout(() => timeout.abort(), 10_000);
	try {
		const res = await fetchFn(url, { ...init, signal: timeout.signal });
		if (res.status === 401) {
			throw new AppError('unauthorized', 'Agromonitoring did not accept the key.');
		}
		if (!res.ok) throw new Error(`Agromonitoring answered ${res.status}`);
		return schema.parse(await res.json());
	} catch (error) {
		if (error instanceof AppError) throw error;
		// Not the error itself, whose cause could hold the address.
		const { name, message } = error as Error;
		console.error('Agromonitoring request failed:', `${name}: ${message}`);
		throw new AppError('unavailable', 'Agromonitoring is not available right now.');
	} finally {
		clearTimeout(timer);
	}
}
