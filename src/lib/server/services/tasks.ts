import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, gte, lte } from 'drizzle-orm';
import type { PlainDate } from '../../dates';
import { isStorableText } from '../../schemas/text';
import { completion, taskFilter, taskInput, taskPatch, taskWindow } from '../../schemas/tasks';
import { dueWindow, type Anchor } from '../../tasks/anchor';
import { AppError, type Ctx } from '../context';
import { event, task } from '../db/schema';
import { modules } from '../engine/modules';
import { checkInput } from '../forms';
import { checkAreaInUse } from './areas';
import type { LogEntry } from './log';
import { closeFromTask, reopenFromTask } from './lines';
import { attachOccurrences, occurrenceOfTask, type TaskOccurrence } from './occurrence-read';
import { holdRuns, layOutRun } from './runs';
import {
	changeTaskRow,
	closeTaskRow,
	dayDone,
	reopenTaskRow,
	taskNotFound,
	type TaskRow
} from './task-rows';
import { yardToday } from './yard-read';

export type TaskStatus = 'todo' | 'done' | 'skipped';
export type TaskOrigin = 'manual' | 'rule' | 'ai';
export type Task = {
	id: string;
	title: string;
	notes: string;
	areaId: string | null;
	dueStart: PlainDate;
	dueEnd: PlainDate;
	status: TaskStatus;
	origin: TaskOrigin;
	sourceUrl: string | null;
	anchor: Anchor | null;
	pinned: boolean;
	completedOn: PlainDate | null;
	/** The step of a program it stands for, and how far along that is. */
	occurrence: TaskOccurrence | null;
};
export type TaskInput = {
	title: string;
	notes?: string;
	areaId?: string | null;
	origin?: TaskOrigin;
	sourceUrl?: string | null;
} & (
	| { dueStart: PlainDate; dueEnd: PlainDate }
	| { anchor: Omit<Anchor, 'windowDays'> & { windowDays?: number } }
);

/** The table keeps the four anchor columns all set or all empty. */
function toAnchor(row: TaskRow): Anchor | null {
	const { anchorEventId, anchorEdge, anchorOffsetDays, anchorWindowDays } = row;
	if (anchorEventId === null) return null;
	return {
		eventId: anchorEventId,
		edge: anchorEdge!,
		offsetDays: anchorOffsetDays!,
		windowDays: anchorWindowDays!
	};
}

/** The row's own part of a task. `attachOccurrences` adds the rest. */
export function toTask(row: TaskRow): Omit<Task, 'occurrence'> {
	const { id, title, notes, areaId, dueStart, dueEnd } = row;
	const { status, origin, sourceUrl, pinned, completedOn } = row;
	return {
		id,
		title,
		notes,
		areaId,
		dueStart,
		dueEnd,
		status,
		origin,
		sourceUrl,
		anchor: toAnchor(row),
		pinned,
		completedOn
	};
}

async function wholeTask(ctx: Ctx, row: TaskRow): Promise<Task> {
	const [whole] = await attachOccurrences(ctx, [toTask(row)]);
	return whole;
}

/** An id the database cannot hold names no task, and asking it would only fail. */
function checkTaskId(id: string): void {
	if (!isStorableText(id)) throw taskNotFound();
}

/**
 * The event a task follows, held until the transaction ends so that its dates cannot change between
 * working out a window from them and storing it. Undefined if there is none.
 */
async function findHeldEvent(ctx: Ctx, eventId: string) {
	const [row] = await ctx.db.select().from(event).where(eq(event.id, eventId)).for('share');
	return row;
}

/** The same, for an event that has to be there. */
async function holdEvent(ctx: Ctx, eventId: string) {
	const row = await findHeldEvent(ctx, eventId);
	if (!row) throw new AppError('not_found', 'There is no such event.');
	return row;
}

/** A task's row, held so that two changes at once cannot both act on the same status. */
async function holdTask(ctx: Ctx, id: string): Promise<TaskRow> {
	checkTaskId(id);
	const [row] = await ctx.db.select().from(task).where(eq(task.id, id)).for('update');
	if (!row) throw taskNotFound();
	return row;
}

/**
 * A step's task once its run has been laid out. That can take the task away, when nothing in the
 * step is due any more: it is then given as it last was.
 */
async function afterLayout(ctx: Ctx, last: Task): Promise<Task> {
	const [row] = await ctx.db.select().from(task).where(eq(task.id, last.id));
	return row ? wholeTask(ctx, row) : { ...last, occurrence: null };
}

async function changeTask(ctx: Ctx, id: string, changes: Partial<TaskRow>): Promise<Task> {
	return wholeTask(ctx, await changeTaskRow(ctx, id, changes));
}

export async function createTask(ctx: Ctx, input: TaskInput): Promise<Task> {
	const parsed = checkInput(taskInput, input);
	const { title, notes = '', areaId = null, origin = 'manual', sourceUrl = null, anchor } = parsed;

	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		if (areaId !== null) await checkAreaInUse(inTx, areaId, 'areaId');
		// The schema has made sure of both dates when there is no anchor.
		const window = anchor
			? dueWindow(await holdEvent(inTx, anchor.eventId), anchor)
			: { dueStart: parsed.dueStart!, dueEnd: parsed.dueEnd! };
		const [row] = await tx
			.insert(task)
			.values({
				id: randomUUID(),
				title,
				notes,
				areaId,
				...window,
				status: 'todo',
				origin,
				sourceUrl,
				anchorEventId: anchor?.eventId,
				anchorEdge: anchor?.edge,
				anchorOffsetDays: anchor?.offsetDays,
				anchorWindowDays: anchor?.windowDays,
				createdAt: ctx.now
			})
			.returning();
		return { ...toTask(row), occurrence: null };
	});
}

/**
 * Changes what a task says and where it is. Its dates change through `rescheduleTask`. The title and
 * area of a step's task come from its program, so there only the notes can change.
 */
export async function updateTask(
	ctx: Ctx,
	id: string,
	patch: Partial<Pick<Task, 'title' | 'notes' | 'areaId'>>
): Promise<Task> {
	const changes = checkInput(taskPatch, patch);
	// An update has to set something.
	if (Object.values(changes).every((value) => value === undefined)) return getTask(ctx, id);

	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		const current = await holdTask(inTx, id);
		// A form sends every field, so one that is as it was is no change.
		const { title = current.title, areaId = current.areaId } = changes;
		const isRenamedOrMoved = title !== current.title || areaId !== current.areaId;
		if (isRenamedOrMoved && (await occurrenceOfTask(inTx, id))) {
			throw new AppError('conflict', 'This comes from a program. Change it there.');
		}
		// A task keeps an area that has since been archived, so only a new one is checked.
		if (changes.areaId != null && changes.areaId !== current.areaId) {
			await checkAreaInUse(inTx, changes.areaId, 'areaId');
		}
		return changeTask(inTx, id, changes);
	});
}

/**
 * Moves a task that is still to do by hand. From then on it stays where it was put, whatever its
 * event does. The steps that follow a step's task count from there.
 */
export async function rescheduleTask(
	ctx: Ctx,
	id: string,
	w: { dueStart: PlainDate; dueEnd: PlainDate }
): Promise<Task> {
	const window = checkInput(taskWindow, w);
	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		checkTaskId(id);
		const step = await occurrenceOfTask(inTx, id);
		// The runs before the task, the order a layout takes them in.
		if (step) await holdRuns(inTx);
		const current = await holdTask(inTx, id);
		if (current.status !== 'todo') {
			throw new AppError('conflict', `That task is already ${current.status}.`);
		}
		const moved = await changeTask(inTx, id, { ...window, pinned: true });
		if (!step) return moved;
		await layOutRun(inTx, step.runId);
		return afterLayout(inTx, moved);
	});
}

/** Marks a task that is still to do as done or skipped, with the lines of its step, and logs it. */
async function closeTask(
	ctx: Ctx,
	id: string,
	action: Extract<LogEntry['action'], 'done' | 'skipped'>,
	occurredOn: PlainDate,
	details?: LogEntry['details']
): Promise<Task> {
	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		checkTaskId(id);
		if (await closeFromTask(inTx, id, action, occurredOn, modules, details)) {
			return getTask(inTx, id);
		}
		const current = await holdTask(inTx, id);
		if (current.status !== 'todo') {
			throw new AppError('conflict', `That task is already ${current.status}.`);
		}
		return wholeTask(inTx, await closeTaskRow(inTx, current, action, occurredOn, details));
	});
}

/** Done today where the yard is, unless an earlier day is given. */
export async function completeTask(
	ctx: Ctx,
	id: string,
	opts: { on?: PlainDate; details?: Record<string, unknown> } = {}
): Promise<Task> {
	const { on, details } = checkInput(completion, opts);
	return closeTask(ctx, id, 'done', await dayDone(ctx, on), details);
}

export async function skipTask(ctx: Ctx, id: string): Promise<Task> {
	return closeTask(ctx, id, 'skipped', await yardToday(ctx));
}

/**
 * Puts a done or skipped task back to do. One that follows an event, and was not moved by hand,
 * takes the event's dates as they are now: it did not move while it was closed. A step's task takes
 * every line with it.
 */
export async function reopenTask(ctx: Ctx, id: string): Promise<Task> {
	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		// The event before the task, the order a change to the event takes them in.
		const before = await getTask(inTx, id);
		if (await reopenFromTask(inTx, id)) {
			return afterLayout(inTx, { ...before, status: 'todo', completedOn: null });
		}
		const { anchor } = before;
		// An event deleted since the task was read leaves it unanchored, on the dates it has.
		const followed = anchor && (await findHeldEvent(inTx, anchor.eventId));
		const current = await holdTask(inTx, id);
		if (current.status === 'todo') {
			throw new AppError('conflict', 'That task is still to do.');
		}
		const window = followed && !current.pinned ? dueWindow(followed, anchor) : {};
		return wholeTask(inTx, await reopenTaskRow(inTx, current, window));
	});
}

/** Removes a task. What the log says about it stays. A step's would only be made again. */
export async function deleteTask(ctx: Ctx, id: string): Promise<void> {
	checkTaskId(id);
	if (await occurrenceOfTask(ctx, id)) {
		throw new AppError('conflict', 'This comes from a program. Skip it, or change the program.');
	}
	const [row] = await ctx.db.delete(task).where(eq(task.id, id)).returning({ id: task.id });
	if (!row) throw taskNotFound();
}

export async function getTask(ctx: Ctx, id: string): Promise<Task> {
	checkTaskId(id);
	const [row] = await ctx.db.select().from(task).where(eq(task.id, id));
	if (!row) throw taskNotFound();
	return wholeTask(ctx, row);
}

/** The soonest due first. `from` and `to` keep the tasks whose window overlaps them, both counted. */
export async function listTasks(
	ctx: Ctx,
	f: {
		status?: TaskStatus;
		areaId?: string;
		from?: PlainDate;
		to?: PlainDate;
		limit?: number;
		offset?: number;
	} = {}
): Promise<Task[]> {
	const { status, areaId, from, to, limit, offset } = checkInput(taskFilter, f);
	const rows = await ctx.db
		.select()
		.from(task)
		.where(
			and(
				status === undefined ? undefined : eq(task.status, status),
				areaId === undefined ? undefined : eq(task.areaId, areaId),
				from === undefined ? undefined : gte(task.dueEnd, from),
				to === undefined ? undefined : lte(task.dueStart, to)
			)
		)
		.orderBy(asc(task.dueStart), asc(task.dueEnd), asc(task.createdAt), asc(task.id))
		.limit(limit ?? Number.MAX_SAFE_INTEGER)
		.offset(offset ?? 0);
	return attachOccurrences(ctx, rows.map(toTask));
}

/** How many tasks follow an event, whatever their status. */
export async function countAnchoredTasks(ctx: Ctx, eventId: string): Promise<number> {
	if (!isStorableText(eventId)) return 0;
	const [row] = await ctx.db
		.select({ tasks: count() })
		.from(task)
		.where(eq(task.anchorEventId, eventId));
	return row.tasks;
}

/**
 * Moves the tasks that follow an event to where its dates now put them, and says how many moved.
 * Done, skipped and hand-rescheduled tasks stay. Called with a transaction, it is part of it.
 */
export async function recomputeAnchoredTasks(ctx: Ctx, eventId: string): Promise<number> {
	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		const followed = await holdEvent(inTx, eventId);
		const rows = await tx
			.select()
			.from(task)
			.where(and(eq(task.anchorEventId, eventId), eq(task.status, 'todo'), eq(task.pinned, false)))
			.for('update');

		let moved = 0;
		for (const row of rows) {
			const window = dueWindow(followed, toAnchor(row)!);
			if (window.dueStart === row.dueStart && window.dueEnd === row.dueEnd) continue;
			await changeTaskRow(inTx, row.id, window);
			moved++;
		}
		return moved;
	});
}
