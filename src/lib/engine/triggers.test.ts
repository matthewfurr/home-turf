import { describe, expect, it } from 'vitest';
import { seriesFor, trigger } from './triggers';
import type { Trigger } from './types';

const date: Trigger = { kind: 'date', on: '03-01', windowDays: 14 };
const event: Trigger = {
	kind: 'event',
	series: 'last_spring_frost',
	edge: 'start',
	offsetDays: 7,
	beforeDays: 3,
	afterDays: 10
};
const milestone: Trigger = {
	kind: 'milestone',
	measure: 'soil_temp',
	direction: 'rises',
	value: 12.78,
	beforeDays: 14,
	afterDays: 14,
	fallback: '03-01'
};
const after: Trigger = { kind: 'after', stepId: 's1', itemId: 'i1', minDays: 28, maxDays: 42 };
const whenever: Trigger = {
	kind: 'whenever',
	measure: 'rain',
	lookbackDays: 21,
	aggregate: 'sum',
	below: 2.5,
	windowDays: 7,
	restDays: 7
};

const accepts = (value: unknown) => trigger.safeParse(value).success;

describe('trigger', () => {
	it.each([date, event, milestone, after, whenever])('takes a plain $kind trigger', (value) => {
		expect(trigger.parse(value)).toEqual(value);
	});

	it('refuses a kind it does not know', () => {
		expect(accepts({ kind: 'moon', windowDays: 14 })).toBe(false);
	});

	it('takes only a real day of the year, 29 February among them', () => {
		expect(accepts({ ...date, on: '02-29' })).toBe(true);
		expect(accepts({ ...date, on: '02-30' })).toBe(false);
		expect(accepts({ ...date, on: '3-01' })).toBe(false);
		expect(accepts({ ...milestone, fallback: '04-31' })).toBe(false);
	});

	it('takes only whole days from 0 to 366', () => {
		expect(accepts({ ...event, offsetDays: 0, beforeDays: 0, afterDays: 366 })).toBe(true);
		for (const days of [-1, 1.5, 367]) {
			expect(accepts({ ...milestone, beforeDays: days })).toBe(false);
			expect(accepts({ ...after, minDays: days })).toBe(false);
			expect(accepts({ ...whenever, restDays: days })).toBe(false);
		}
	});

	it('takes an offset from its event of up to two years either way', () => {
		for (const offsetDays of [-730, -1, 730]) {
			expect(accepts({ ...event, offsetDays })).toBe(true);
		}
		for (const offsetDays of [-731, 1.5, 731]) {
			expect(accepts({ ...event, offsetDays })).toBe(false);
		}
	});

	it('needs a window, a look back and a longest gap of at least a day', () => {
		expect(accepts({ ...date, windowDays: 0 })).toBe(false);
		expect(accepts({ ...whenever, windowDays: 0 })).toBe(false);
		expect(accepts({ ...whenever, lookbackDays: 0 })).toBe(false);
		expect(accepts({ ...after, minDays: 0, maxDays: 0 })).toBe(false);
	});

	it('refuses a longest gap shorter than the shortest one', () => {
		expect(accepts({ ...after, minDays: 10, maxDays: 10 })).toBe(true);
		expect(accepts({ ...after, minDays: 10, maxDays: 9 })).toBe(false);
	});

	it('needs exactly one of below and above', () => {
		expect(accepts({ ...whenever, below: undefined, above: 30 })).toBe(true);
		expect(accepts({ ...whenever, above: 30 })).toBe(false);
		expect(accepts({ ...whenever, below: undefined })).toBe(false);
	});

	it('refuses a series or a step that is not named', () => {
		expect(accepts({ ...event, series: '' })).toBe(false);
		expect(accepts({ ...after, stepId: '' })).toBe(false);
	});
});

describe('seriesFor', () => {
	it('names the series an event or milestone trigger follows', () => {
		expect(seriesFor(event)).toBe('last_spring_frost');
		expect(seriesFor(milestone)).toBe('milestone:soil_temp:rises:12.8');
	});

	it('gives null for a trigger that follows no series', () => {
		expect(seriesFor(date)).toBeNull();
		expect(seriesFor(after)).toBeNull();
		expect(seriesFor(whenever)).toBeNull();
	});
});
