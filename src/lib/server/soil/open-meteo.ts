import { z } from 'zod';
import type { PlainDate } from '../../dates';
import { AppError } from '../context';

export type SoilDay = { date: PlainDate; meanC: number; minC: number; maxC: number };

const openMeteo = 'https://api.open-meteo.com/v1/forecast';

const response = z.object({
	hourly: z.object({
		// Local times, like '2027-03-14T05:00', in the zone asked for.
		time: z.array(z.string()),
		soil_temperature_6cm: z.array(z.number().nullable())
	})
});

/**
 * Soil temperature 6 cm down, in Celsius, on each of the seven days before `today`, from
 * Open-Meteo. A day with no values is left out.
 */
export async function fetchSoilDays(
	q: { latitude: number; longitude: number; timeZone: string; today: PlainDate },
	fetchFn: typeof fetch = fetch
): Promise<SoilDay[]> {
	// The variable is for the end-to-end tests, which answer from a stub of their own.
	const url = new URL(process.env.HOME_TURF_FORECAST_URL ?? openMeteo);
	url.search = new URLSearchParams({
		latitude: String(q.latitude),
		longitude: String(q.longitude),
		hourly: 'soil_temperature_6cm',
		past_days: '7',
		forecast_days: '1',
		timezone: q.timeZone
	}).toString();

	const timeout = new AbortController();
	const timer = setTimeout(() => timeout.abort(), 10_000);
	try {
		const res = await fetchFn(url, { signal: timeout.signal });
		if (!res.ok) throw new Error(`Forecast answered ${res.status}`);
		const { hourly } = response.parse(await res.json());

		const byDate = new Map<PlainDate, number[]>();
		hourly.time.forEach((time, i) => {
			const date = time.slice(0, 10);
			const value = hourly.soil_temperature_6cm[i];
			// Today is not over, so it has no mean yet.
			if (date >= q.today || value == null) return;
			const values = byDate.get(date);
			if (values) values.push(value);
			else byDate.set(date, [value]);
		});
		return Array.from(byDate, ([date, values]) => ({
			date,
			meanC: values.reduce((sum, value) => sum + value, 0) / values.length,
			minC: Math.min(...values),
			maxC: Math.max(...values)
		}));
	} catch (error) {
		console.error('Soil temperature fetch failed:', error);
		throw new AppError('unavailable', 'Soil temperature is not available right now.');
	} finally {
		clearTimeout(timer);
	}
}
