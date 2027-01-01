import { describe, expect, it } from 'vitest';
import { yardInput } from './yard';

const ok = {
	name: 'Home',
	placeName: 'Columbia, South Carolina',
	latitude: 34.0,
	longitude: -81.03,
	timeZone: 'America/New_York',
	hardinessZone: '8b',
	lastSpringFrost: '03-20',
	firstFallFrost: '11-10'
};

describe('yardInput', () => {
	it('accepts a complete yard', () => {
		expect(yardInput.safeParse(ok).success).toBe(true);
	});

	it.each([
		{ hardinessZone: '8' },
		{ hardinessZone: '14a' },
		{ lastSpringFrost: '02-30' },
		{ lastSpringFrost: '3-20' },
		{ timeZone: 'Mars/Olympus' },
		{ timeZone: '+05:00' },
		{ latitude: 91 },
		{ latitude: '' },
		{ longitude: 'east' }
	])('refuses %o', (bad) => {
		expect(yardInput.safeParse({ ...ok, ...bad }).success).toBe(false);
	});

	it('accepts 29 February', () => {
		expect(yardInput.safeParse({ ...ok, lastSpringFrost: '02-29' }).success).toBe(true);
	});

	it('reads the coordinates a form submits as text', () => {
		const result = yardInput.parse({ ...ok, latitude: '34.0007', longitude: '-81.0348' });
		expect([result.latitude, result.longitude]).toEqual([34.0007, -81.0348]);
	});
});
