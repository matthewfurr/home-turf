import { describe, expect, it, test } from 'vitest';
import { dueWindow, edgeDate, isFixed, isFrostDate, isMilestone, isOneDay } from './anchor';

const bloom = {
	expectedStart: '2027-01-10',
	expectedEnd: '2027-04-10',
	actualStart: null,
	actualEnd: null
};

describe('edgeDate', () => {
	it("is the edge's expected date until it is confirmed", () => {
		expect(edgeDate(bloom, 'start')).toBe('2027-01-10');
		expect(edgeDate(bloom, 'end')).toBe('2027-04-10');
	});

	it('is the actual date once it is, for that edge only', () => {
		expect(edgeDate({ ...bloom, actualEnd: '2027-04-02' }, 'end')).toBe('2027-04-02');
		expect(edgeDate({ ...bloom, actualEnd: '2027-04-02' }, 'start')).toBe('2027-01-10');
		expect(edgeDate({ ...bloom, actualStart: '2027-01-20' }, 'start')).toBe('2027-01-20');
	});
});

describe('dueWindow', () => {
	it('starts the offset from the edge and lasts the window', () => {
		expect(dueWindow(bloom, { edge: 'end', offsetDays: 0, windowDays: 21 })).toEqual({
			dueStart: '2027-04-10',
			dueEnd: '2027-04-30'
		});
		expect(dueWindow(bloom, { edge: 'start', offsetDays: -14, windowDays: 1 })).toEqual({
			dueStart: '2026-12-27',
			dueEnd: '2026-12-27'
		});
	});
});

test('an event is one day by its expected dates', () => {
	expect(isOneDay(bloom)).toBe(false);
	expect(isOneDay({ ...bloom, expectedEnd: bloom.expectedStart })).toBe(true);
});

test('a milestone is not a frost date, but is just as fixed', () => {
	expect(isFrostDate({ kind: 'milestone' })).toBe(false);
	expect(isFrostDate({ kind: 'first_fall_frost' })).toBe(true);
	expect(isMilestone({ kind: 'milestone' })).toBe(true);
	expect(isFixed({ kind: 'milestone' })).toBe(true);
	expect(isFixed({ kind: 'last_spring_frost' })).toBe(true);
	expect(isFixed({ kind: 'custom' })).toBe(false);
});
