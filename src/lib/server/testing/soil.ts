import { vi } from 'vitest';
import { addDays } from '../../dates';

/** 8 to 15 March 2027 is what has been, "today" (the 15th), and 15 days after it. */
const days = Array.from({ length: 24 }, (_, i) => addDays('2027-03-07', i));

/** Open-Meteo answering with a noon soil reading and a day's rain for each of those days. */
export const forecast = ({ soilC = 12, rainMm = 0 }: { soilC?: number; rainMm?: number } = {}) => ({
	hourly: {
		time: days.map((day) => `${day}T12:00`),
		soil_temperature_6cm: days.map(() => soilC)
	},
	daily: { time: days, precipitation_sum: days.map(() => rainMm) }
});

/**
 * Answers every request with `forecast`, except that an archive request, one with a `start_date`,
 * gets only the days it asked for, as the real archive would.
 */
export const weatherStub = (opts?: { soilC?: number; rainMm?: number }) =>
	vi.fn<typeof fetch>((input) => {
		const { searchParams } = new URL(input as URL);
		const from = searchParams.get('start_date');
		const to = searchParams.get('end_date');
		const answer = forecast(opts);
		if (from && to) {
			const { time, soil_temperature_6cm } = answer.hourly;
			const asked = time.map((at) => at.slice(0, 10) >= from && at.slice(0, 10) <= to);
			answer.hourly = {
				time: time.filter((_, i) => asked[i]),
				soil_temperature_6cm: soil_temperature_6cm.filter((_, i) => asked[i])
			};
		}
		return Promise.resolve(Response.json(answer));
	});

export const weatherDown = () =>
	vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')));

/**
 * Agromonitoring, which registers any square as `polygonId` and reads `t10C` there at `at`, or
 * answers everything with `status`.
 */
export const agroStub = ({
	t10C = 12,
	at = new Date('2027-03-15T12:00:00Z'),
	polygonId = 'polygon-1',
	status = 200
}: { t10C?: number; at?: Date; polygonId?: string; status?: number } = {}) =>
	vi.fn<typeof fetch>((input) => {
		if (status !== 200) return Promise.resolve(new Response('no', { status }));
		const { pathname } = new URL(input as URL);
		return Promise.resolve(
			Response.json(
				pathname.endsWith('/polygons')
					? { id: polygonId }
					: { dt: at.getTime() / 1000, t10: t10C + 273.15, moisture: 0.2, t0: 280 }
			)
		);
	});
