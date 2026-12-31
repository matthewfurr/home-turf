import { describe, expect, test } from 'vitest';
import { addDays, diffDays, monthDayInYear, todayInZone } from './dates';

describe('addDays', () => {
	test('rolls over the end of a month', () => {
		expect(addDays('2027-02-27', 3)).toBe('2027-03-02');
	});

	test('lands on leap day', () => {
		expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
	});

	test('counts calendar days across a change of the clocks', () => {
		expect(addDays('2027-11-06', 2)).toBe('2027-11-08');
	});

	test('rolls over the end of a year', () => {
		expect(addDays('2027-12-31', 1)).toBe('2028-01-01');
	});
});

describe('diffDays', () => {
	test('counts days from the first date to the second', () => {
		expect(diffDays('2027-04-02', '2027-04-10')).toBe(8);
	});

	test('counts whole days across a change of the clocks', () => {
		expect(diffDays('2027-03-13', '2027-03-15')).toBe(2);
	});
});

describe('todayInZone', () => {
	test('is still the previous day before local midnight', () => {
		expect(todayInZone(new Date('2027-03-01T03:30:00Z'), 'America/New_York')).toBe('2027-02-28');
	});

	test('is the new day after local midnight', () => {
		expect(todayInZone(new Date('2027-03-01T05:30:00Z'), 'America/New_York')).toBe('2027-03-01');
	});

	test('follows daylight time', () => {
		expect(todayInZone(new Date('2027-07-01T03:30:00Z'), 'America/New_York')).toBe('2027-06-30');
	});
});

describe('monthDayInYear', () => {
	test('places a month and day in the year', () => {
		expect(monthDayInYear('03-20', 2027)).toBe('2027-03-20');
	});

	test('falls back to 28 February outside a leap year', () => {
		expect(monthDayInYear('02-29', 2027)).toBe('2027-02-28');
	});

	test('keeps 29 February in a leap year', () => {
		expect(monthDayInYear('02-29', 2028)).toBe('2028-02-29');
	});
});
