import { expect, test } from 'vitest';
import { fieldErrors } from '../server/forms';
import { taskForm, taskInput, taskRequest } from './tasks';

// A form sends every field it has, the ones for the way that was not chosen included.
const fields = {
	title: ' Trim the camellia ',
	notes: '',
	areaId: '',
	when: 'dates',
	dueStart: '2027-03-01',
	dueEnd: '2027-03-07',
	eventId: '',
	edge: 'end',
	offsetDays: '0',
	windowDays: '7'
};

function errors(changes: Partial<typeof fields>) {
	const result = taskForm.safeParse({ ...fields, ...changes });
	return result.success ? {} : fieldErrors(result.error);
}

test('dates are kept and the event fields left out', () => {
	expect(taskForm.parse(fields)).toEqual({
		title: 'Trim the camellia',
		notes: '',
		areaId: null,
		dueStart: '2027-03-01',
		dueEnd: '2027-03-07'
	});
});

test('an event becomes an anchor and the dates are left out', () => {
	const followed = { when: 'event', eventId: 'e1', offsetDays: '-7', windowDays: '21' };
	expect(taskForm.parse({ ...fields, ...followed, dueStart: '' })).toEqual({
		title: 'Trim the camellia',
		notes: '',
		areaId: null,
		anchor: { eventId: 'e1', edge: 'end', offsetDays: -7, windowDays: 21 }
	});
});

test('each problem is named by the field it is in', () => {
	expect(errors({ title: ' ', dueStart: '' })).toEqual({
		title: 'Enter a title.',
		dueStart: 'Enter a date, like 2027-03-20.'
	});
	expect(errors({ dueEnd: '2027-02-01' })).toEqual({
		dueEnd: "The end can't be before the start."
	});
	expect(errors({ when: 'event', offsetDays: '', windowDays: '0' })).toEqual({
		eventId: 'Choose an event.',
		offsetDays: 'Use a whole number of days from -730 to 730.',
		windowDays: 'Use a whole number of days from 1 to 366.'
	});
	expect(errors({ when: 'event', eventId: 'e1', offsetDays: '1.5' })).toEqual({
		offsetDays: 'Use a whole number of days from -730 to 730.'
	});
	expect(errors({ when: 'whenever' })).toEqual({ when: 'Choose when it is due.' });
});

test('neither a form nor an API body can say where a task came from', () => {
	expect(taskForm.parse({ ...fields, origin: 'ai' })).not.toHaveProperty('origin');
	const body = { title: 'Mow', dueStart: '2027-03-01', dueEnd: '2027-03-01', origin: 'ai' };
	expect(taskRequest.parse(body)).not.toHaveProperty('origin');
	// The app's own code still can.
	const sourceUrl = 'https://example.com/mowing';
	expect(taskInput.parse({ ...body, sourceUrl })).toMatchObject({ origin: 'ai', sourceUrl });
});

test.each(['rule', 'ai'])('a task from %s has to say where the advice comes from', (origin) => {
	const task = { title: 'Mow', dueStart: '2027-03-01', dueEnd: '2027-03-01', origin };
	for (const sourceUrl of [undefined, null]) {
		const refused = taskInput.safeParse({ ...task, sourceUrl });
		expect(refused.success ? {} : fieldErrors(refused.error)).toEqual({
			sourceUrl: 'A task made by a rule or the AI needs a link to its source.'
		});
	}
	expect(taskInput.safeParse({ ...task, sourceUrl: 'https://example.com' }).success).toBe(true);
	expect(taskInput.safeParse({ ...task, origin: 'manual' }).success).toBe(true);
});
