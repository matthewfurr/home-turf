import { diffDays, formatDate, formatDateRange, type PlainDate } from '../dates';
import type { Task } from '../server/services/tasks';

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });

/** A day still to come: 'tomorrow', then its weekday while that is not in doubt, then its date. */
function comingDay(day: PlainDate, today: PlainDate): string {
	const away = diffDays(today, day);
	if (away === 1) return 'tomorrow';
	return away <= 6 ? weekday.format(new Date(day)) : formatDate(day, today);
}

/** Whether the last day of a task's window has passed. */
export function isOverdue(task: Pick<Task, 'dueEnd'>, today: PlainDate): boolean {
	return task.dueEnd < today;
}

/** Whether a task should have been done by now, and still is to be. */
export function isLate(task: Pick<Task, 'status' | 'dueEnd'>, today: PlainDate): boolean {
	return task.status === 'todo' && isOverdue(task, today);
}

/** When a task is due, in a few words, as seen from today. */
export function dueText(task: Pick<Task, 'dueStart' | 'dueEnd'>, today: PlainDate): string {
	const { dueStart, dueEnd } = task;
	if (isOverdue(task, today)) {
		const days = diffDays(dueEnd, today);
		return `overdue by ${days} ${days === 1 ? 'day' : 'days'}`;
	}
	if (today < dueStart) return comingDay(dueStart, today);
	return today === dueEnd ? 'today' : `until ${comingDay(dueEnd, today)}`;
}

/** How a task stands: when it is due while it is to do, and after that how it ended. */
export function statusText(
	task: Pick<Task, 'status' | 'completedOn' | 'dueStart' | 'dueEnd'>,
	today: PlainDate
): string {
	if (task.status === 'todo') return dueText(task, today);
	if (task.status === 'skipped') return 'Skipped';
	if (!task.completedOn) return 'Done';
	return `Done ${task.completedOn === today ? 'today' : formatDate(task.completedOn, today)}`;
}

/** How far a step has come, if it is made of more than one line. */
export function progressText(o: { linesDone: number; linesTotal: number }): string {
	return o.linesTotal > 1 ? `${o.linesDone} of ${o.linesTotal} done` : '';
}

/** What to say once a task is saved. */
export function savedText(
	task: Pick<Task, 'title' | 'dueStart' | 'dueEnd'>,
	today: PlainDate
): string {
	return `“${task.title}” is saved, due ${formatDateRange(task.dueStart, task.dueEnd, today)}.`;
}
