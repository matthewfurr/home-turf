import { z } from 'zod';
import { AppError } from '../context';

export type Place = {
	name: string;
	admin1?: string;
	latitude: number;
	longitude: number;
	timeZone: string;
};

const openMeteo = 'https://geocoding-api.open-meteo.com/v1/search';

const response = z.object({
	// Left out altogether when nothing matches.
	results: z
		.array(
			z.object({
				name: z.string(),
				admin1: z.string().optional(),
				latitude: z.number(),
				longitude: z.number(),
				timezone: z.string()
			})
		)
		.optional()
});

/** Places in the US matching a town name or postal code, from Open-Meteo's GeoNames data. */
export async function searchPlaces(query: string, fetchFn: typeof fetch = fetch): Promise<Place[]> {
	// The variable is for the end-to-end tests, which answer from a stub of their own.
	const url = new URL(process.env.HOME_TURF_GEOCODING_URL ?? openMeteo);
	url.search = new URLSearchParams({ name: query, count: '8', countryCode: 'US' }).toString();

	const timeout = new AbortController();
	const timer = setTimeout(() => timeout.abort(), 5000);
	try {
		const res = await fetchFn(url, { signal: timeout.signal });
		if (!res.ok) throw new Error(`Place search answered ${res.status}`);
		const { results = [] } = response.parse(await res.json());
		return results.map(({ timezone, ...place }) => ({ ...place, timeZone: timezone }));
	} catch (error) {
		console.error('Place search failed:', error);
		throw new AppError('unavailable', 'Place search is not available right now.');
	} finally {
		clearTimeout(timer);
	}
}
