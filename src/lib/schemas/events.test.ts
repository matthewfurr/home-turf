import { expect, test } from 'vitest';
import { eventForm } from './events';

const form = {
	title: ' Camellia bloom ',
	subjectId: '',
	length: 'span',
	expectedStart: '2027-01-10',
	expectedEnd: '2027-04-10'
};
const spring = { expectedStart: '2027-01-10', expectedEnd: '2027-04-10' };

test('the event form gives an event about the yard, or about an area', () => {
	expect(eventForm.parse(form)).toEqual({
		title: 'Camellia bloom',
		subjectType: 'yard',
		subjectId: null,
		...spring
	});
	expect(eventForm.parse({ ...form, subjectId: 'a1' })).toMatchObject({
		subjectType: 'area',
		subjectId: 'a1'
	});
});

test('a one-day event ends when it starts, whatever the hidden end date holds', () => {
	for (const expectedEnd of ['2027-04-10', '']) {
		expect(eventForm.parse({ ...form, length: 'day', expectedEnd })).toMatchObject({
			expectedStart: '2027-01-10',
			expectedEnd: '2027-01-10'
		});
	}
});

test('what is missing is named by its field', () => {
	const refused = eventForm.safeParse({ ...form, title: ' ', expectedEnd: '' });
	expect(refused.error?.issues.map(({ path }) => path.join())).toEqual(['title', 'expectedEnd']);
	expect(eventForm.safeParse({ ...form, length: undefined }).error?.issues[0].message).toBe(
		'Choose how long it lasts.'
	);
});
