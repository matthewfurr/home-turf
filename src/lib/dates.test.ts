import { describe, expect, test } from 'vitest';
import {
	addDays,
	diffDays,
	formatDate,
	formatDateRange,
	formatLongDate,
	formatMonth,
	monthDayInYear,
	todayInZone
} from './dates';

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

describe('formatDate', () => {
	test('leaves out the year it is now', () => {
		expect(formatDate('2027-03-14', '2027-12-31')).toBe('Mar 14');
	});

	test('names any other year', () => {
		expect(formatDate('2028-01-01', '2027-12-31')).toBe('Jan 1, 2028');
	});
});

describe('formatDateRange', () => {
	test('gives both ends', () => {
		expect(formatDateRange('2027-12-30', '2028-01-05', '2027-12-31')).toBe('Dec 30 to Jan 5, 2028');
	});

	test('gives a year they share once', () => {
		expect(formatDateRange('2028-01-05', '2028-01-11', '2027-12-31')).toBe('Jan 5 to Jan 11, 2028');
	});

	test('gives a single day once', () => {
		expect(formatDateRange('2027-03-14', '2027-03-14', '2027-03-01')).toBe('Mar 14');
	});
});

test('formatLongDate names the day of the week, and the year when it is not this one', () => {
	expect(formatLongDate('2027-01-04', '2027-06-01')).toBe('Monday, January 4');
	expect(formatLongDate('2027-01-04', '2026-12-31')).toBe('Monday, January 4, 2027');
});

test('formatMonth is the month and its year', () => {
	expect(formatMonth('2027-01')).toBe('January 2027');
});
