import { describe, expect, it } from 'vitest';
import { addDays } from '../dates';
import { crossing, expectedOn, type Watch } from './milestones';

const warm = (from: string, n: number, value = 13) =>
	Array.from({ length: n }, (_, i) => ({ date: addDays(from, i), value }));
const cold = (from: string, n: number) => warm(from, n, 5);

const watch: Watch = { measure: 'soil-temperature', direction: 'rises', value: 12.8 };
const none = { watch, year: 2027, today: '2027-01-21', readings: [], forecast: [], history: [] };
// It crossed on February 20, February 24 and March 1 in the three past years.
const base = {
	...none,
	forecast: cold('2027-01-21', 16),
	history: [...warm('2024-02-20', 3), ...warm('2025-02-24', 3), ...warm('2026-03-01', 3)]
};

describe('crossing', () => {
	it('does not count one warm day', () => {
		expect(
			crossing(
				[...warm('2027-02-01', 1), ...warm('2027-02-02', 5, 10)],
				{ direction: 'rises', value: 12.8 },
				2027
			)
		).toBeNull();
	});

	it('counts the first of three days running', () => {
		expect(
			crossing(
				[...warm('2027-02-10', 2, 10), ...warm('2027-02-12', 3)],
				{ direction: 'rises', value: 12.8 },
				2027
			)
		).toBe('2027-02-12');
	});

	it('needs the three days to follow one another', () => {
		const days = [
			{ date: '2027-02-12', value: 13 },
			{ date: '2027-02-13', value: 13 },
			{ date: '2027-02-15', value: 13 }
		];
		expect(crossing(days, { direction: 'rises', value: 12.8 }, 2027)).toBeNull();
	});

	it('does not read a cold spring as autumn', () => {
		expect(
			crossing(warm('2027-03-01', 10, 5), { direction: 'falls', value: 21.1 }, 2027)
		).toBeNull();
		expect(crossing(warm('2027-10-08', 3, 20), { direction: 'falls', value: 21.1 }, 2027)).toBe(
			'2027-10-08'
		);
	});

	it('counts a day that is exactly the value', () => {
		expect(crossing(warm('2027-02-12', 3, 12.8), watch, 2027)).toBe('2027-02-12');
		expect(crossing(warm('2027-10-08', 3, 21.1), { direction: 'falls', value: 21.1 }, 2027)).toBe(
			'2027-10-08'
		);
	});

	it('takes the days in any order', () => {
		const days = [...warm('2027-02-10', 2, 10), ...warm('2027-02-12', 3)].reverse();
		expect(crossing(days, watch, 2027)).toBe('2027-02-12');
	});

	it('believes the later of two entries for a date', () => {
		const run = warm('2027-02-12', 3);
		expect(crossing([...run, { date: '2027-02-13', value: 10 }], watch, 2027)).toBeNull();
		expect(crossing([{ date: '2027-02-13', value: 10 }, ...run], watch, 2027)).toBe('2027-02-12');
	});

	it('ignores days outside the year', () => {
		expect(crossing(warm('2026-12-30', 4), watch, 2027)).toBeNull();
		expect(crossing(warm('2027-12-30', 4), watch, 2027)).toBeNull();
	});
});

describe('expectedOn', () => {
	it('takes the day the forecast shows', () => {
		expect(
			expectedOn({
				watch,
				year: 2027,
				today: '2027-02-20',
				readings: warm('2027-02-15', 5, 10),
				forecast: [...warm('2027-02-20', 2, 10), ...warm('2027-02-22', 14)],
				history: []
			})
		).toEqual({ on: '2027-02-22', by: 'forecast' });
	});

	it('joins the end of the readings to the start of the forecast', () => {
		expect(
			expectedOn({
				...none,
				today: '2027-02-20',
				readings: warm('2027-02-18', 2),
				forecast: warm('2027-02-20', 1)
			})
		).toEqual({ on: '2027-02-18', by: 'forecast' });
	});

	it('believes a reading over the forecast for the same day', () => {
		expect(
			expectedOn({
				...none,
				readings: warm('2027-02-19', 1, 10),
				forecast: warm('2027-02-19', 3)
			})
		).toBeNull();
	});

	it('takes the middle of the past years when the forecast does not reach it', () => {
		expect(expectedOn({ ...base, today: '2027-01-21' })).toEqual({
			on: '2027-02-24',
			by: 'history'
		});
	});

	it('takes the earlier of the two middle days', () => {
		const history = [...base.history, ...warm('2023-03-05', 3)];
		expect(expectedOn({ ...base, history })?.on).toBe('2027-02-24');
	});

	it('looks back five years and no further', () => {
		const history = [...warm('2021-01-05', 3), ...warm('2022-04-01', 3), ...warm('2027-01-05', 3)];
		expect(expectedOn({ ...none, history })).toEqual({ on: '2027-04-01', by: 'history' });
	});

	it('never expects a day the forecast has ruled out', () => {
		expect(expectedOn({ ...base, today: '2027-02-15', forecast: cold('2027-02-15', 16) })?.on).toBe(
			'2027-03-03'
		);
		expect(expectedOn({ ...none, forecast: cold('2027-02-15', 16), fallback: '03-01' })).toEqual({
			on: '2027-03-03',
			by: 'fallback'
		});
	});

	it('moves past a day that is the last the forecast covers', () => {
		expect(expectedOn({ ...base, forecast: cold('2027-02-09', 16) })?.on).toBe('2027-02-25');
	});

	it('never expects a day the readings have ruled out', () => {
		const readings = cold('2027-02-20', 21);
		expect(expectedOn({ ...base, forecast: [], readings })).toEqual({
			on: '2027-03-13',
			by: 'history'
		});
		expect(expectedOn({ ...none, readings, fallback: '03-01' })).toEqual({
			on: '2027-03-13',
			by: 'fallback'
		});
	});

	it('leaves the day as it is when nothing has been read or forecast this year', () => {
		expect(
			expectedOn({
				...base,
				readings: cold('2026-12-01', 20),
				forecast: []
			})
		).toEqual({ on: '2027-02-24', by: 'history' });
	});

	it('does not move the day out of the year', () => {
		expect(
			expectedOn({
				...none,
				watch: { ...watch, direction: 'falls', value: 21.1 },
				forecast: warm('2027-12-20', 16, 25),
				fallback: '11-01'
			})?.on
		).toBe('2027-12-31');
	});

	it('uses the module’s date when there is no past data, and nothing when there is neither', () => {
		expect(expectedOn({ ...none, fallback: '03-01' })).toEqual({
			on: '2027-03-01',
			by: 'fallback'
		});
		expect(expectedOn(none)).toBeNull();
	});

	it('puts February 29 on February 28 outside leap years', () => {
		expect(expectedOn({ ...none, fallback: '02-29' })?.on).toBe('2027-02-28');
		expect(expectedOn({ ...none, history: warm('2024-02-29', 3) })?.on).toBe('2027-02-28');
	});
});
