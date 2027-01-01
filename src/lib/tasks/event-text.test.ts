import { expect, test } from 'vitest';
import { eventText } from './event-text';

const today = '2027-01-15';
const bloom = {
	expectedStart: '2027-01-10',
	expectedEnd: '2027-04-10',
	actualStart: null,
	actualEnd: null
};

test('a span says what is expected of each end and what is confirmed', () => {
	expect(eventText(bloom, today)).toBe('Expected Jan 10 to Apr 10');
	expect(eventText({ ...bloom, actualStart: '2027-01-12' }, today)).toBe(
		'Started Jan 12, expected to finish Apr 10'
	);
	expect(eventText({ ...bloom, actualEnd: '2027-04-02' }, today)).toBe(
		'Expected to start Jan 10, finished Apr 2'
	);
	expect(eventText({ ...bloom, actualStart: '2027-01-12', actualEnd: '2027-04-02' }, today)).toBe(
		'Started Jan 12, finished Apr 2'
	);
});

test('a one-day event is expected, or has happened', () => {
	const day = { ...bloom, expectedEnd: '2027-01-10' };
	expect(eventText(day, today)).toBe('Expected Jan 10');
	expect(eventText({ ...day, actualStart: '2027-01-11', actualEnd: '2027-01-11' }, today)).toBe(
		'Happened Jan 11'
	);
});
