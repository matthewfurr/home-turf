/** What people do with the lines of a step, and the step and its task keeping up with them. */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { PlainDate } from '../../dates';
import type { ItemFacts } from '../../engine/types';
import { lineCorrection, lineDone } from '../../schemas/lines';
import { isStorableText } from '../../schemas/text';
import { AppError, type Ctx } from '../context';
import {
	occurrence,
	occurrenceLine,
	program,
	programItem,
	programRun,
	programStep,
	task
} from '../db/schema';
import {
	factsOf,
	findModule,
	modules,
	type EngineModule,
	type ModuleRegistry
} from '../engine/modules';
import { checkInput } from '../forms';
import type { LogEntry } from './log';
import { occurrenceOfTask } from './occurrence-read';
import {
	close,
	isPlacedByHand,
	storedOccurrences,
	type LineRow,
	type StoredOccurrence
} from './run-inputs';
import { changeLine, differs, writeClosed } from './run-writes';
import { holdRuns, layOutRun } from './runs';
import { changeTaskRow, dayDone, reopenTaskRow, taskNotFound } from './task-rows';
import { yardToday } from './yard-read';

/** One line, or every line of an item in an occurrence. */
export type LineTarget = { lineId: string } | { occurrenceId: string; itemId: string };

/** An occurrence held for a change, with what is needed to tell its module. */
type Held = {
	stored: StoredOccurrence;
	programId: string;
	/** Undefined once the module is gone. There is then nobody to tell. */
	module: EngineModule | undefined;
	registry: ModuleRegistry;
};

/** Marks what is still to do of a line or an item as done: today, unless an earlier day is given. */
export async function markDone(
	ctx: Ctx,
	target: LineTarget,
	input: { on?: PlainDate; details?: Record<string, unknown> } = {},
	registry: ModuleRegistry = modules
): Promise<void> {
	const { on, details } = checkInput(lineDone, input);
	const day = await dayDone(ctx, on);
	await changeTarget(ctx, target, registry, async (inTx, held, lines) => {
		await doLines(inTx, held, toBeDone(lines), day, details);
		await settle(inTx, held);
	});
}

/** Marks what is still to do of a line or an item as skipped, left out or not. */
export async function markSkipped(
	ctx: Ctx,
	target: LineTarget,
	registry: ModuleRegistry = modules
): Promise<void> {
	await changeTarget(ctx, target, registry, async (inTx, held, lines) => {
		await skipLines(inTx, held, toDo(lines));
		await settle(inTx, held);
	});
}

/**
 * Puts a line, or the lines of an item, back to do. What was recorded on each is kept. One that was
 * left out when its step closed is to do already, and only opens the step again. One that is left
 * out now is to do all the same, until someone keeps it.
 */
export async function putBack(
	ctx: Ctx,
	target: LineTarget,
	registry: ModuleRegistry = modules
): Promise<void> {
	await changeTarget(ctx, target, registry, async (inTx, held, lines) => {
		const settled = lines.filter((line) => line.state !== 'todo');
		if (!settled.length && held.stored.state === 'open') {
			throw new AppError('conflict', 'That is still to do.');
		}
		await reopenLines(inTx, held, settled);
		await reopen(inTx, held, settled.length ? settled : lines, false);
	});
}

/** Changes the day a line was done, or what was recorded on it. It stays done. */
export async function correctLine(
	ctx: Ctx,
	lineId: string,
	patch: { on?: PlainDate; details?: Record<string, unknown> },
	registry: ModuleRegistry = modules
): Promise<void> {
	const { on, details: corrected } = checkInput(lineCorrection, patch);
	if (on !== undefined) await dayDone(ctx, on);
	await changeTarget(ctx, { lineId }, registry, async (inTx, held, [line]) => {
		if (line.state !== 'done') {
			throw new AppError('conflict', 'Only something that is done can be corrected.');
		}
		const details = corrected ?? line.details;
		const doneOn = on ?? line.doneOn;
		if (!differs(line, { doneOn, details })) return;
		await changeLine(inTx, held.module, line, 'corrected', {
			doneOn,
			details,
			// One its module no longer takes still counts for what it did.
			facts: (await describe(inTx, held, line, details)) ?? line.facts
		});
		await settle(inTx, held);
	});
}

/**
 * Closes a step's task, with every line that is still to do. False when the task is not a step's.
 * `details` go on the task's log entry: each line keeps its own.
 */
export async function closeFromTask(
	ctx: Ctx,
	taskId: string,
	action: 'done' | 'skipped',
	on: PlainDate,
	registry: ModuleRegistry = modules,
	details?: LogEntry['details']
): Promise<boolean> {
	return changeFromTask(ctx, taskId, registry, async (inTx, held) => {
		const { state, task, lines } = held.stored;
		const status = state === 'open' ? task?.status : state;
		if (status !== 'todo') throw new AppError('conflict', `That task is already ${status}.`);
		const due = lines.filter(isDue);
		if (action === 'skipped') {
			// One put there by hand is kept even when its items have gone, so there may be none.
			await skipLines(inTx, held, lines.filter(isToDo));
		} else if (due.length) {
			await doLines(inTx, held, due, on);
		} else {
			const message = lines.some(isToDo)
				? 'Everything left in this step is left out, so there is nothing to mark as done. Keep an item in the program, or skip the step.'
				: 'This step has no items, so there is nothing to mark as done. You can skip it.';
			throw new AppError('conflict', message);
		}
		await settle(inTx, held, { details });
	});
}

/**
 * Puts a step's task back to do, with every line. If all of them are then left out it stays where it
 * was, as one moved by hand does. False when the task is not a step's.
 */
export async function reopenFromTask(
	ctx: Ctx,
	taskId: string,
	registry: ModuleRegistry = modules
): Promise<boolean> {
	return changeFromTask(ctx, taskId, registry, async (inTx, held) => {
		const { task, lines } = held.stored;
		if (task?.status === 'todo') throw new AppError('conflict', 'That task is still to do.');
		const settled = lines.filter((line) => line.state !== 'todo');
		await reopenLines(inTx, held, settled);
		await reopen(inTx, held, settled, true);
	});
}

/**
 * Lays a run out after one of its steps was put back or moved by hand, and refuses that if the step
 * is no longer called for, or a line that was put back no longer has a place. The caller's
 * transaction is then undone: nobody should lose a task, or what was recorded, by putting it back.
 * `wholeTask` is given when something was put back, and says whether that was all of its task.
 */
export async function layOutInPlace(
	ctx: Ctx,
	{ id, runId }: { id: string; runId: string },
	linesBack: LineRow[] = [],
	wholeTask?: boolean,
	registry: ModuleRegistry = modules
): Promise<void> {
	const putBack = wholeTask === undefined ? undefined : { id, wholeTask };
	await layOutRun(ctx, runId, { putBack }, registry);
	const [now] = await storedOccurrences(ctx, eq(occurrence.id, id));
	if (!now && (await areInProgram(ctx, linesBack))) {
		throw new AppError('conflict', 'That step is no longer called for.');
	}
	const isBack = ({ id }: LineRow) => now?.lines.some((l) => l.id === id && l.state === 'todo');
	if (!linesBack.every(isBack)) {
		const message =
			'That item is no longer in the program for this area, so it cannot be put back.';
		throw new AppError('conflict', message);
	}
}

/** Whether the items of some lines are all still in their program. */
async function areInProgram(ctx: Ctx, lines: LineRow[]): Promise<boolean> {
	const ids = [...new Set(lines.map((line) => line.itemId))];
	const kept = await ctx.db
		.select({ id: programItem.id })
		.from(programItem)
		.innerJoin(programStep, eq(programStep.id, programItem.stepId))
		.where(
			and(
				inArray(programItem.id, ids),
				isNull(programItem.removedAt),
				isNull(programStep.removedAt)
			)
		);
	return kept.length === ids.length;
}

async function changeTarget(
	ctx: Ctx,
	target: LineTarget,
	registry: ModuleRegistry,
	change: (ctx: Ctx, held: Held, lines: LineRow[]) => Promise<void>
): Promise<void> {
	const isTarget = (line: LineRow) =>
		'lineId' in target ? line.id === target.lineId : line.itemId === target.itemId;
	await changeOccurrence(
		ctx,
		(inTx) => occurrenceOf(inTx, target),
		registry,
		async (inTx, held) => {
			const lines = held.stored.lines.filter(isTarget);
			if (!lines.length) throw lineNotFound();
			await change(inTx, held, lines);
		}
	);
}

async function changeFromTask(
	ctx: Ctx,
	taskId: string,
	registry: ModuleRegistry,
	change: (ctx: Ctx, held: Held) => Promise<void>
): Promise<boolean> {
	// Read without holding anything, since the runs have to be held before the task is.
	if (!(await occurrenceOfTask(ctx, taskId))) return false;
	await changeOccurrence(
		ctx,
		async (inTx) => {
			const found = await occurrenceOfTask(inTx, taskId);
			// A layout that went first can have taken it away.
			if (!found) throw taskNotFound();
			return found.id;
		},
		registry,
		change
	);
	return true;
}

/**
 * Makes a change to an occurrence, all or nothing: its lines, then the occurrence and its task to
 * match them, then the rest of the run. `find` gives the occurrence, and is only asked
 * once the runs are held: another change can have taken it away before that.
 */
async function changeOccurrence(
	ctx: Ctx,
	find: (ctx: Ctx) => Promise<string>,
	registry: ModuleRegistry,
	change: (ctx: Ctx, held: Held) => Promise<void>
): Promise<void> {
	await ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		// Before the occurrence and its task, the order a layout takes them in.
		await holdRuns(inTx);
		await change(inTx, await holdOccurrence(inTx, await find(inTx), registry));
	});
}

async function occurrenceOf(ctx: Ctx, target: LineTarget): Promise<string> {
	if ('occurrenceId' in target) return target.occurrenceId;
	// An id the database cannot hold names no line, and asking it would only fail.
	if (!isStorableText(target.lineId)) throw lineNotFound();
	const [row] = await ctx.db
		.select({ id: occurrenceLine.occurrenceId })
		.from(occurrenceLine)
		.where(eq(occurrenceLine.id, target.lineId));
	if (!row) throw lineNotFound();
	return row.id;
}

/** An occurrence and its task, held until the transaction ends, as they stand now. */
async function holdOccurrence(ctx: Ctx, id: string, registry: ModuleRegistry): Promise<Held> {
	if (!isStorableText(id)) throw lineNotFound();
	const [row] = await ctx.db
		.select({
			taskId: occurrence.taskId,
			programId: programRun.programId,
			module: program.module
		})
		.from(occurrence)
		.innerJoin(programRun, eq(programRun.id, occurrence.runId))
		.innerJoin(program, eq(program.id, programRun.programId))
		.where(eq(occurrence.id, id))
		.for('update', { of: occurrence });
	if (!row) throw lineNotFound();
	if (row.taskId !== null) {
		await ctx.db.select({ id: task.id }).from(task).where(eq(task.id, row.taskId)).for('update');
	}
	const [stored] = await storedOccurrences(ctx, eq(occurrence.id, id));
	return { stored, programId: row.programId, module: findModule(registry, row.module), registry };
}

function lineNotFound(): AppError {
	return new AppError('not_found', 'There is no such line.');
}

/** The lines still to do, or a refusal when there is none. */
function toDo(lines: LineRow[]): LineRow[] {
	const found = lines.filter(isToDo);
	if (!found.length) throw new AppError('conflict', 'That is already done.');
	return found;
}

/** The lines that "done" applies to. One that is left out is passed over, unless it is all there is. */
function toBeDone(lines: LineRow[]): LineRow[] {
	const found = lines.filter(isDue);
	if (found.length) return found;
	const nothingDone = lines.every((line) => line.state === 'todo');
	const message = nothingDone ? 'That is left out. Keep it first.' : 'That is already done.';
	throw new AppError('conflict', message);
}

function isToDo({ state }: LineRow): boolean {
	return state === 'todo';
}

function isDue({ state, leftOut }: LineRow): boolean {
	return state === 'todo' && !leftOut;
}

async function doLines(
	ctx: Ctx,
	held: Held,
	lines: LineRow[],
	on: PlainDate,
	given?: LineRow['details']
): Promise<void> {
	for (const line of lines) {
		// Done again after being put back, it starts from what was recorded before.
		const details = given ?? line.details;
		const facts = await describe(ctx, held, line, details);
		await changeLine(ctx, held.module, line, 'done', { state: 'done', doneOn: on, details, facts });
	}
}

async function skipLines(ctx: Ctx, held: Held, lines: LineRow[]): Promise<void> {
	for (const line of lines)
		await changeLine(ctx, held.module, line, 'skipped', { state: 'skipped' });
}

async function reopenLines(ctx: Ctx, held: Held, lines: LineRow[]): Promise<void> {
	const reopened = { state: 'todo', doneOn: null, facts: null } as const;
	for (const line of lines) await changeLine(ctx, held.module, line, 'reopened', reopened);
}

/** What a line counts for from the day it is done, whatever its item or its areas become later. */
async function describe(
	ctx: Ctx,
	{ module, programId }: Held,
	line: LineRow,
	details: LineRow['details']
): Promise<ItemFacts | null> {
	return module ? factsOf(ctx, module, line.payload, programId, details) : null;
}

/**
 * Closes an occurrence and its task once someone's change has left nothing in it due, and lays the
 * run out. What is left out does not hold it open here, as it does in any other layout: whoever did
 * the rest has seen that it was left out. Where only the layout finds that the rest is now left out,
 * it closes the occurrence itself, before it would take the task away.
 *
 * One put where it is by hand is there for what is left out to be decided on, so a change to its
 * lines leaves it open until none is left to do. `ofTask` is given when the whole task was closed,
 * which closes the step all the same. Its `details` go on the task's log entry.
 */
async function settle(
	ctx: Ctx,
	{ stored, registry }: Held,
	ofTask?: { details?: LogEntry['details'] }
): Promise<void> {
	const waits = !ofTask && stored.state === 'open' && isPlacedByHand(stored);
	// A skipped step keeps the day it was skipped. A done one follows its last line, if corrected.
	if (!stored.lines.some(waits ? isToDo : isDue) && stored.state !== 'skipped') {
		close(stored, await yardToday(ctx));
		await writeClosed(ctx, stored, ofTask?.details);
		const { task, closedOn } = stored;
		if (task?.status === 'done' && task.completedOn !== closedOn) {
			await changeTaskRow(ctx, task.id, { completedOn: closedOn });
		}
	}
	await layOutRun(ctx, stored.runId, { actedOn: waits ? undefined : stored.id }, registry);
}

/**
 * Opens an occurrence and its task again, where they are closed, for lines that were put back. The
 * layout then dates them, and says afresh which lines are left out.
 */
async function reopen(
	ctx: Ctx,
	{ stored, registry }: Held,
	linesBack: LineRow[],
	wholeTask: boolean
): Promise<void> {
	const { id, state, task } = stored;
	if (state !== 'open') {
		await ctx.db
			.update(occurrence)
			.set({ state: 'open', closedOn: null })
			.where(eq(occurrence.id, id));
	}
	if (task && task.status !== 'todo') await reopenTaskRow(ctx, task);
	await layOutInPlace(ctx, stored, linesBack, wholeTask, registry);
}
