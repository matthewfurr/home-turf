import { describe, expect, test } from 'vitest';
import { addDays } from '../dates';
import { patternForDate } from './lawn-pattern';

describe('patternForDate', () => {
	test('same date, same pattern', () => {
		expect(patternForDate('2027-03-15')).toBe(patternForDate('2027-03-15'));
	});

	test('never the same two days running, and all four appear', () => {
		const seen = new Set<string>();
		let prev = patternForDate('2026-12-31');
		for (let i = 1; i <= 366; i++) {
			const p = patternForDate(addDays('2026-12-31', i));
			expect(p).not.toBe(prev);
			seen.add(p);
			prev = p;
		}
		expect(seen.size).toBe(4);
	});
});
