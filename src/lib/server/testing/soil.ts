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

export const weatherStub = (opts?: { soilC?: number; rainMm?: number }) =>
	vi.fn<typeof fetch>(() => Promise.resolve(Response.json(forecast(opts))));

export const weatherDown = () =>
	vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')));
