import { and, between, desc, eq, inArray, isNull, max, or } from 'drizzle-orm';
import { addDays, type PlainDate } from '../../dates';
import { EVENT_DAYS, TASK_DAYS } from '../../tasks/week-span';
import type { Ctx } from '../context';
import { logEntry, task } from '../db/schema';
import { listEvents, type YardEvent } from './events';
import { attachOccurrences } from './occurrence-read';
import { listTasks, toTask, type Task } from './tasks';
import { yardToday } from './yard';

export type WeekView = {
	today: PlainDate;
	dueNow: Task[];
	comingUp: Task[];
	recent: Task[];
	events: YardEvent[];
};

/**
 * What the yard needs around today. An area narrows the tasks to its own, and the events to its own
 * and the whole yard's.
 */
export async function weekView(ctx: Ctx, f: { areaId?: string } = {}): Promise<WeekView> {
	const { areaId } = f;
	const today = await yardToday(ctx);
	const [open, recent, events] = await Promise.all([
		listTasks(ctx, { status: 'todo', areaId, to: addDays(today, TASK_DAYS) }),
		listClosed(ctx, { from: addDays(today, -TASK_DAYS), to: today, areaId }),
		listEvents(ctx, { from: addDays(today, -EVENT_DAYS), to: addDays(today, EVENT_DAYS) })
	]);
	return {
		today,
		dueNow: open.filter(({ dueStart }) => dueStart <= today),
		comingUp: open.filter(({ dueStart }) => dueStart > today),
		recent,
		events: events.filter(
			(e) => areaId === undefined || e.subjectType === 'yard' || e.subjectId === areaId
		)
	};
}

/**
 * Tasks done or skipped between two dates, the latest first. The log is what knows when a task was
 * skipped. An entry counts only if it agrees with how the task stands now: a task can have been
 * reopened and closed again since.
 */
async function listClosed(
	ctx: Ctx,
	{ from, to, areaId }: { from: PlainDate; to: PlainDate; areaId?: string }
): Promise<Task[]> {
	const rows = await ctx.db
		.select({ task })
		.from(logEntry)
		.innerJoin(task, eq(logEntry.taskId, task.id))
		.where(
			and(
				between(logEntry.occurredOn, from, to),
				inArray(task.status, ['done', 'skipped']),
				eq(logEntry.action, task.status),
				or(isNull(task.completedOn), eq(task.completedOn, logEntry.occurredOn)),
				areaId === undefined ? undefined : eq(task.areaId, areaId)
			)
		)
		.groupBy(task.id)
		.orderBy(desc(max(logEntry.occurredOn)), desc(max(logEntry.sequence)));
	return attachOccurrences(
		ctx,
		rows.map((row) => toTask(row.task))
	);
}
