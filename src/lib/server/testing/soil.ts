import { vi } from 'vitest';

/** Open-Meteo answering with noon readings for 8 to 15 March 2027, the last being "today". */
export const forecast = (temperature = 12) => ({
	hourly: {
		time: Array.from({ length: 8 }, (_, i) => `2027-03-${String(8 + i).padStart(2, '0')}T12:00`),
		soil_temperature_6cm: Array<number>(8).fill(temperature)
	}
});

export const soilStub = (temperature?: number) =>
	vi.fn<typeof fetch>(() => Promise.resolve(Response.json(forecast(temperature))));

export const soilDown = () =>
	vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')));
