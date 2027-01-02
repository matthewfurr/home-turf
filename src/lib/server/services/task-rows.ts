/** Changes to a task's own row, for the services that decide when one is made. */
import { eq } from 'drizzle-orm';
import type { PlainDate } from '../../dates';
import { AppError, type Ctx } from '../context';
import { task } from '../db/schema';
import { addLogEntry, type LogEntry } from './log';
import { yardToday } from './yard-read';

export type TaskRow = typeof task.$inferSelect;

export function taskNotFound(): AppError {
	return new AppError('not_found', 'There is no such task.');
}

/** The day something is done: today where the yard is, unless an earlier one is given. */
export async function dayDone(ctx: Ctx, on?: PlainDate): Promise<PlainDate> {
	const today = await yardToday(ctx);
	if (on !== undefined && on > today) {
		const message = "A task can't be done on a day that hasn't come.";
		throw new AppError('invalid', message, { on: message });
	}
	return on ?? today;
}

export async function changeTaskRow(
	ctx: Ctx,
	id: string,
	changes: Partial<TaskRow>
): Promise<TaskRow> {
	const [row] = await ctx.db.update(task).set(changes).where(eq(task.id, id)).returning();
	if (!row) throw taskNotFound();
	return row;
}

/**
 * Marks a task as done or skipped, and logs it. The caller holds the row and has seen that it is
 * still to do.
 */
export async function closeTaskRow(
	ctx: Ctx,
	row: TaskRow,
	action: Extract<LogEntry['action'], 'done' | 'skipped'>,
	occurredOn: PlainDate,
	details?: LogEntry['details']
): Promise<TaskRow> {
	const completedOn = action === 'done' ? occurredOn : null;
	const closed = await changeTaskRow(ctx, row.id, { status: action, completedOn });
	await addLogEntry(ctx, { taskId: row.id, taskTitle: row.title, action, occurredOn, details });
	return closed;
}

/**
 * Puts a task back to do, on a new window if one is given, and logs it. The caller holds the row and
 * has seen that it is closed.
 */
export async function reopenTaskRow(
	ctx: Ctx,
	row: TaskRow,
	window: Partial<Pick<TaskRow, 'dueStart' | 'dueEnd'>> = {}
): Promise<TaskRow> {
	const reopened = await changeTaskRow(ctx, row.id, {
		status: 'todo',
		completedOn: null,
		...window
	});
	await addLogEntry(ctx, {
		taskId: row.id,
		taskTitle: row.title,
		action: 'reopened',
		occurredOn: await yardToday(ctx)
	});
	return reopened;
}
