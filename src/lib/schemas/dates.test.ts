import { describe, expect, test } from 'vitest';
import { plainDate } from './dates';

describe('plainDate', () => {
	test.each(['2027-03-20', '2028-02-29', '2027-12-31', '1900-01-01', '2200-12-31'])(
		'takes %s',
		(value) => {
			expect(plainDate.parse(value)).toBe(value);
		}
	);

	test.each([
		'2027-02-29',
		'2027-02-30',
		'2027-13-01',
		'2027-00-10',
		'2027-3-20',
		'2027-03-20T00:00:00Z',
		'0000-01-01',
		'0001-01-01',
		'1899-12-31',
		'2201-01-01',
		'9999-12-31',
		'',
		undefined,
		20270320
	])('refuses %s', (value) => {
		expect(plainDate.safeParse(value).success).toBe(false);
	});
});
