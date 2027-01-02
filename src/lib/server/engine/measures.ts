/** The readings a milestone can wait for: where each day's value comes from, and what to call it. */
import type { DayValue, Watch } from '../../engine/milestones';
import type { PlainDate } from '../../dates';
import { formatThreshold } from '../../units';
import type { Ctx } from '../context';
import { listRain } from '../services/rain';
import { listSoil } from '../services/soil';

export type Measure = {
	id: string;
	/** One value for each day there is a reading for, the earliest first. */
	daily(ctx: Ctx, from: PlainDate, to: PlainDate): Promise<DayValue[]>;
	title(watch: Watch): string;
	/** Whether days to come are forecast for it, which can move an expected date. */
	hasForecast: boolean;
};
export type MeasureRegistry = Record<string, Measure>;

export const measures: MeasureRegistry = {
	soil_temp: {
		id: 'soil_temp',
		hasForecast: true,
		daily: async (ctx, from, to) =>
			(await listSoil(ctx, { from, to })).map(({ date, meanC }) => ({ date, value: meanC })),
		title: ({ direction, value }) =>
			`Soil ${direction === 'rises' ? 'warms' : 'cools'} to ${formatThreshold('soil_temp', value)}`
	},
	rain: {
		id: 'rain',
		hasForecast: false,
		daily: async (ctx, from, to) =>
			(await listRain(ctx, { from, to })).map(({ date, totalMm }) => ({ date, value: totalMm })),
		title: ({ direction, value }) =>
			`Rain ${direction === 'rises' ? 'reaches' : 'falls to'} ${formatThreshold('rain', value)}`
	}
};
