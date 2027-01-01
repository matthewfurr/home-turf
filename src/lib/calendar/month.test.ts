import { describe, expect, it, test } from 'vitest';
import { fillDay, layoutSpans, monthMatrix, monthShowing, readMonth, shiftMonth } from './month';

describe('monthMatrix', () => {
	it('is the weeks that hold the month, from Sunday to Saturday', () => {
		const m = monthMatrix(2027, 2); // Starts on a Monday.
		expect(m[0][0]).toBe('2027-01-31');
		expect(m[0][1]).toBe('2027-02-01');
		expect(m.at(-1)!.at(-1)).toBe('2027-03-06');
		expect(m.length).toBe(5);
		expect(m.every((week) => week.length === 7)).toBe(true);
	});

	it('has as many weeks as the month needs', () => {
		expect(monthMatrix(2026, 2).length).toBe(4); // Fits four weeks exactly.
		expect(monthMatrix(2027, 1).length).toBe(6); // 31 days from a Friday.
	});

	it('runs over the end of the year', () => {
		const m = monthMatrix(2026, 12);
		expect(m[0][0]).toBe('2026-11-29');
		expect(m.at(-1)!.at(-1)).toBe('2027-01-02');
	});
});

describe('layoutSpans', () => {
	const m = monthMatrix(2027, 2);

	it('splits a span into one piece for each week', () => {
		const segs = layoutSpans([{ id: 'bloom', start: '2027-01-10', end: '2027-04-10' }], m);
		expect(segs.length).toBe(5);
		expect(segs[0]).toMatchObject({
			row: 0,
			startCol: 0,
			endCol: 6,
			continuesBefore: true,
			continuesAfter: true
		});
	});

	it('says which piece holds the start and which the end', () => {
		expect(layoutSpans([{ id: 'a', start: '2027-02-03', end: '2027-02-08' }], m)).toEqual([
			{
				id: 'a',
				row: 0,
				startCol: 3,
				endCol: 6,
				lane: 0,
				continuesBefore: false,
				continuesAfter: true
			},
			{
				id: 'a',
				row: 1,
				startCol: 0,
				endCol: 1,
				lane: 0,
				continuesBefore: true,
				continuesAfter: false
			}
		]);
	});

	it('gives spans that share a day lanes of their own', () => {
		const lanes = (items: Parameters<typeof layoutSpans>[0]) =>
			Object.fromEntries(layoutSpans(items, m).map(({ id, lane }) => [id, lane]));
		expect(
			lanes([
				{ id: 'late', start: '2027-02-10', end: '2027-02-12' },
				{ id: 'early', start: '2027-02-08', end: '2027-02-10' }
			])
		).toEqual({ early: 0, late: 1 });
		// The first lane is free again once what was in it has ended.
		expect(
			lanes([
				{ id: 'one', start: '2027-02-08', end: '2027-02-09' },
				{ id: 'two', start: '2027-02-10', end: '2027-02-10' }
			])
		).toEqual({ one: 0, two: 0 });
		// Of two that start together the longer is on top.
		expect(
			lanes([
				{ id: 'day', start: '2027-02-08', end: '2027-02-08' },
				{ id: 'week', start: '2027-02-08', end: '2027-02-12' }
			])
		).toEqual({ week: 0, day: 1 });
	});

	it('leaves out what is not in the month', () => {
		expect(layoutSpans([{ id: 'a', start: '2027-03-07', end: '2027-03-09' }], m)).toEqual([]);
	});
});

describe('fillDay', () => {
	it('puts chips in the places the bars leave', () => {
		expect(fillDay([0, 2], 2, 4)).toEqual({ chips: [1, 3], hidden: 0 });
	});

	it('uses every place when everything fits', () => {
		expect(fillDay([0], 3, 4)).toEqual({ chips: [1, 2, 3], hidden: 0 });
	});

	it('keeps the last place to say how many more there are', () => {
		expect(fillDay([0], 4, 4)).toEqual({ chips: [1, 2], hidden: 2 });
		// A bar never takes the last place, because on another of its days that may be needed.
		expect(fillDay([0, 1, 2, 3], 0, 4)).toEqual({ chips: [], hidden: 1 });
	});
});

test('readMonth takes only months it can show', () => {
	expect(readMonth('2027-02')).toBe('2027-02');
	for (const bad of [null, '', '2027', '2027-13', '2027-2', '2027-02-01', '1899-12', '1900-01']) {
		expect(readMonth(bad)).toBeUndefined();
	}
});

test('shiftMonth crosses the year', () => {
	expect(shiftMonth('2026-12', 1)).toBe('2027-01');
	expect(shiftMonth('2027-01', -1)).toBe('2026-12');
});

test('monthShowing stays on a month that shows any of it', () => {
	expect(monthShowing('2027-02', '2027-01-10', '2027-04-10')).toBe('2027-02');
	expect(monthShowing('2027-02', '2027-03-06', '2027-03-06')).toBe('2027-02');
	expect(monthShowing('2027-02', '2027-03-07', '2027-04-10')).toBe('2027-03');
	expect(monthShowing(undefined, '2027-03-07', '2027-04-10')).toBe('2027-03');
});
