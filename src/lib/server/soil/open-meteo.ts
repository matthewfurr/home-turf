import { z } from 'zod';
import type { PlainDate } from '../../dates';
import { AppError } from '../context';

export type SoilDay = { date: PlainDate; meanC: number; minC: number; maxC: number };
export type RainDay = { date: PlainDate; totalMm: number };

type Place = { latitude: number; longitude: number; timeZone: string };

const openMeteo = 'https://api.open-meteo.com/v1/forecast';
// Past forecasts, which go back years and offer soil at the same depth as the forecast does.
const openMeteoHistory = 'https://historical-forecast-api.open-meteo.com/v1/forecast';

const historyResponse = z.object({
	hourly: z.object({
		// Local times, like '2027-03-14T05:00', in the zone asked for.
		time: z.array(z.string()),
		soil_temperature_6cm: z.array(z.number().nullable())
	})
});

const weatherResponse = historyResponse.extend({
	daily: z.object({
		time: z.array(z.string()),
		precipitation_sum: z.array(z.number().nullable())
	})
});

/**
 * Soil temperature 6 cm down, in Celsius, and rainfall in mm, from Open-Meteo in one request.
 * `soil` and `rain` are the days before `today`, going back `pastDays`. `soilForecast` is `today`
 * and the days after it, sixteen in all. A day with no values is left out.
 */
export async function fetchWeather(
	q: Place & { today: PlainDate; pastDays: 7 | 92 },
	fetchFn: typeof fetch = fetch
): Promise<{ soil: SoilDay[]; soilForecast: SoilDay[]; rain: RainDay[] }> {
	// The variable is for the end-to-end tests, which answer from a stub of their own.
	const { hourly, daily } = await ask(
		process.env.HOME_TURF_FORECAST_URL ?? openMeteo,
		q,
		{ daily: 'precipitation_sum', past_days: String(q.pastDays), forecast_days: '16' },
		weatherResponse,
		fetchFn
	);
	const days = soilDays(hourly);
	return {
		// Today is not over, so it has no mean or total yet.
		soil: days.filter((day) => day.date < q.today),
		soilForecast: days.filter((day) => day.date >= q.today),
		rain: daily.time.flatMap((date, i) => {
			const totalMm = daily.precipitation_sum[i];
			return date < q.today && totalMm != null ? [{ date, totalMm }] : [];
		})
	};
}

/** Soil temperature on each day from `from` to `to`, both included, from Open-Meteo's archive. */
export async function fetchSoilHistory(
	q: Place & { from: PlainDate; to: PlainDate },
	fetchFn: typeof fetch = fetch
): Promise<SoilDay[]> {
	const { hourly } = await ask(
		process.env.HOME_TURF_HISTORY_URL ?? openMeteoHistory,
		q,
		{ start_date: q.from, end_date: q.to },
		historyResponse,
		fetchFn
	);
	return soilDays(hourly);
}

/** One request for hourly soil temperature at a place, plus whatever else `params` asks for. */
async function ask<T>(
	address: string,
	place: Place,
	params: Record<string, string>,
	schema: z.ZodType<T>,
	fetchFn: typeof fetch
): Promise<T> {
	const url = new URL(address);
	url.search = new URLSearchParams({
		latitude: String(place.latitude),
		longitude: String(place.longitude),
		hourly: 'soil_temperature_6cm',
		...params,
		timezone: place.timeZone
	}).toString();

	const timeout = new AbortController();
	const timer = setTimeout(() => timeout.abort(), 10_000);
	try {
		const res = await fetchFn(url, { signal: timeout.signal });
		if (!res.ok) throw new Error(`Forecast answered ${res.status}`);
		return schema.parse(await res.json());
	} catch (error) {
		console.error('Soil temperature fetch failed:', error);
		throw new AppError('unavailable', 'Soil temperature is not available right now.');
	} finally {
		clearTimeout(timer);
	}
}

/** The mean, lowest and highest of each local day's hours. A day with no values is left out. */
function soilDays(hourly: z.infer<typeof historyResponse>['hourly']): SoilDay[] {
	const byDate = new Map<PlainDate, number[]>();
	hourly.time.forEach((time, i) => {
		const date = time.slice(0, 10);
		const value = hourly.soil_temperature_6cm[i];
		if (value == null) return;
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
}
