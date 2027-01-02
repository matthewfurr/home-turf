import { expect, test } from 'vitest';
import { dueText, isLate, isOverdue, progressText, savedText, statusText } from './due-text';

// 2027-03-01 is a Monday.
const today = '2027-03-01';

test.each([
	// After the window
	['2027-02-20', '2027-02-28', 'overdue by 1 day'],
	['2027-02-20', '2027-02-26', 'overdue by 3 days'],
	['2026-12-31', '2026-12-31', 'overdue by 60 days'],
	// Inside it
	['2027-03-01', '2027-03-01', 'today'],
	['2027-02-20', '2027-03-01', 'today'],
	['2027-03-01', '2027-03-02', 'until tomorrow'],
	['2027-02-20', '2027-03-03', 'until Wednesday'],
	['2027-03-01', '2027-03-07', 'until Sunday'],
	['2027-03-01', '2027-03-08', 'until Mar 8'],
	['2027-03-01', '2028-01-05', 'until Jan 5, 2028'],
	// Before it
	['2027-03-02', '2027-03-20', 'tomorrow'],
	['2027-03-03', '2027-03-03', 'Wednesday'],
	['2027-03-07', '2027-03-07', 'Sunday'],
	['2027-03-08', '2027-03-08', 'Mar 8'],
	['2027-03-14', '2027-03-20', 'Mar 14'],
	['2028-03-14', '2028-03-14', 'Mar 14, 2028']
])('due %s to %s reads "%s"', (dueStart, dueEnd, text) => {
	expect(dueText({ dueStart, dueEnd }, today)).toBe(text);
});

test('a weekday is still a weekday across a new year', () => {
	expect(dueText({ dueStart: '2027-01-02', dueEnd: '2027-01-02' }, '2026-12-31')).toBe('Saturday');
});

test('a task is overdue from the day after its last', () => {
	expect(isOverdue({ dueEnd: '2027-02-28' }, today)).toBe(true);
	expect(isOverdue({ dueEnd: '2027-03-01' }, today)).toBe(false);
});

test('statusText says when it is due until it is done or skipped', () => {
	const task = { dueStart: '2027-03-10', dueEnd: '2027-03-12', completedOn: null };
	expect(statusText({ ...task, status: 'todo' }, '2027-03-14')).toBe('overdue by 2 days');
	expect(statusText({ ...task, status: 'skipped' }, '2027-03-14')).toBe('Skipped');
	expect(statusText({ ...task, status: 'done' }, '2027-03-14')).toBe('Done');
	const done = { ...task, status: 'done', completedOn: '2027-03-12' } as const;
	expect(statusText(done, '2027-03-12')).toBe('Done today');
	expect(statusText(done, '2027-03-14')).toBe('Done Mar 12');
});

test('only a task that is still to do can be late', () => {
	const task = { dueEnd: '2027-03-12' };
	expect(isLate({ ...task, status: 'todo' }, '2027-03-13')).toBe(true);
	expect(isLate({ ...task, status: 'todo' }, '2027-03-12')).toBe(false);
	expect(isLate({ ...task, status: 'done' }, '2027-03-13')).toBe(false);
	expect(isLate({ ...task, status: 'skipped' }, '2027-03-13')).toBe(false);
});

test('savedText names the task and its dates', () => {
	const task = { title: 'Mulch', dueStart: '2027-03-10', dueEnd: '2027-03-12' };
	expect(savedText(task, today)).toBe('“Mulch” is saved, due Mar 10 to Mar 12.');
});

test('progressText counts the lines of a step that has more than one', () => {
	expect(progressText({ linesDone: 2, linesTotal: 4 })).toBe('2 of 4 done');
	expect(progressText({ linesDone: 0, linesTotal: 2 })).toBe('0 of 2 done');
	expect(progressText({ linesDone: 0, linesTotal: 1 })).toBe('');
	expect(progressText({ linesDone: 0, linesTotal: 0 })).toBe('');
});
