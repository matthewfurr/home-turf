/** Writes a run that has been worked out: its occurrences, their lines, and a task for each. */
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { eq, inArray } from 'drizzle-orm';
import type { LineOut, OccurrenceOut } from '../../engine/types';
import type { Ctx } from '../context';
import { occurrence, occurrenceLine, task } from '../db/schema';
import {
	isOf,
	mayChange,
	titleOf,
	type LineRow,
	type StepRow,
	type StoredOccurrence,
	type WorkedOut
} from './run-inputs';
import type { Run } from './run-order';
import type { LogEntry } from './log';
import { closeTaskRow } from './task-rows';

/**
 * Stores what changed of a run, so that laying the same one out twice changes nothing. The caller
 * holds the run.
 */
export async function writeRun(
	ctx: Ctx,
	run: Run,
	workedOut: WorkedOut,
	rebase: boolean
): Promise<void> {
	const { steps, stored, closing, dropped, result } = workedOut;
	await deleteLines(ctx, dropped);

	const undated = new Set(result.undated.map((u) => u.stepId));
	for (const before of stored) {
		if (closing.has(before.id)) await writeClosed(ctx, before);
		if (!mayChange(before)) continue;
		const out = result.occurrences.find((o) => isOf(o, before));
		if (out ? out.remove : !undated.has(before.stepId)) {
			await ctx.db.delete(occurrence).where(eq(occurrence.id, before.id));
			await deleteTask(ctx, before);
		} else if (!out && !before.lines.some((l) => l.state === 'todo' && !l.leftOut)) {
			// One whose step has lost its day keeps the one it had: it is the best that is known.
			await deleteTask(ctx, before);
		}
	}
	for (const out of result.occurrences) {
		const step = steps.find((s) => s.id === out.stepId)!;
		const before = stored.find((o) => isOf(out, o));
		// What is done or skipped stays as it was, and a deleted step starts nothing new.
		if (out.remove || (before ? !mayChange(before) : step.removedAt)) continue;
		const { id, lines } = await writeOccurrence(ctx, run, out, before, rebase, workedOut);
		await writeTask(ctx, { id, before, out, step, lines }, workedOut);
	}
}

/**
 * Stores that an occurrence has closed, and closes its task unless someone has already. `details` go
 * on the task's log entry.
 */
export async function writeClosed(
	ctx: Ctx,
	closed: StoredOccurrence,
	details?: LogEntry['details']
): Promise<void> {
	const { id, state, closedOn, expectedOn, dueStart, dueEnd, task } = closed;
	await ctx.db
		.update(occurrence)
		.set({ state, closedOn, expectedOn, dueStart, dueEnd })
		.where(eq(occurrence.id, id));
	if (state !== 'open' && task?.status === 'todo') {
		await closeTaskRow(ctx, task, state, closedOn!, details);
	}
}

async function deleteTask(ctx: Ctx, { taskId }: StoredOccurrence): Promise<void> {
	if (taskId) await ctx.db.delete(task).where(eq(task.id, taskId));
}

async function deleteLines(ctx: Ctx, lines: LineRow[]): Promise<void> {
	if (!lines.length) return;
	await ctx.db.delete(occurrenceLine).where(
		inArray(
			occurrenceLine.id,
			lines.map((l) => l.id)
		)
	);
}

/** The line as the rest of the run needs it: what it goes on, and whether it still has to be done. */
type Standing = { subject: string; due: boolean };

/** Stores an open occurrence and its lines as they came out. */
async function writeOccurrence(
	ctx: Ctx,
	run: Run,
	out: OccurrenceOut,
	before: StoredOccurrence | undefined,
	rebase: boolean,
	workedOut: WorkedOut
): Promise<{ id: string; lines: Standing[] }> {
	const { stepId, number, expectedOn, dueStart, dueEnd } = out;
	const dates = { expectedOn, dueStart, dueEnd };
	const baselines = {
		baselineExpectedOn: expectedOn,
		baselineStart: dueStart,
		baselineEnd: dueEnd
	};
	if (!before) {
		const id = randomUUID();
		await ctx.db.insert(occurrence).values({
			id,
			runId: run.id,
			stepId,
			number,
			...dates,
			...baselines,
			basis: out.basis,
			state: 'open'
		});
		return { id, lines: await writeLines(ctx, id, out.lines, [], workedOut) };
	}

	const next = rebase
		? // It has not moved from a best case that is where it now is.
			{ ...dates, ...baselines, basis: { ...out.basis, movedDays: 0 } }
		: { ...dates, basis: out.basis };
	if (differs(before, next)) {
		await ctx.db.update(occurrence).set(next).where(eq(occurrence.id, before.id));
	}
	return {
		id: before.id,
		lines: await writeLines(ctx, before.id, out.lines, before.lines, workedOut)
	};
}

/** Stores an occurrence's lines to do. Ones done or skipped are left as they are. */
async function writeLines(
	ctx: Ctx,
	occurrenceId: string,
	outs: LineOut[],
	before: LineRow[],
	{ items }: WorkedOut
): Promise<Standing[]> {
	const settled = before.filter((l) => l.state !== 'todo');
	const isSame = (a: { itemId: string; subject: string }, b: typeof a) =>
		a.itemId === b.itemId && a.subject === b.subject;
	const standing: Standing[] = settled.map(({ subject }) => ({ subject, due: false }));

	// A layout says nothing of a skipped line, which keeps its place among the others.
	const skippedAt = new Set(before.filter((l) => l.state === 'skipped').map((l) => l.position));
	let position = 0;
	for (const out of outs) {
		do position++;
		while (skippedAt.has(position));
		if (settled.some((l) => isSame(l, out))) continue;
		const { itemId, subject, leftOut, findings } = out;
		const { payload } = items.find((item) => item.id === itemId)!;
		const next = { position, payload, leftOut, findings };
		const stored = before.find((l) => isSame(l, out));
		if (!stored) {
			await ctx.db
				.insert(occurrenceLine)
				.values({ id: randomUUID(), occurrenceId, itemId, subject, state: 'todo', ...next });
		} else if (differs(stored, next)) {
			await ctx.db.update(occurrenceLine).set(next).where(eq(occurrenceLine.id, stored.id));
		}
		standing.push({ subject, due: !leftOut });
	}
	await deleteLines(
		ctx,
		before.filter((l) => l.state === 'todo' && !outs.some((out) => isSame(l, out)))
	);
	return standing;
}

/** Gives an open occurrence its task, or takes it away when nothing in it falls due. */
async function writeTask(
	ctx: Ctx,
	{
		id,
		before,
		out,
		step,
		lines
	}: {
		id: string;
		before?: StoredOccurrence;
		out: OccurrenceOut;
		step: StepRow;
		lines: Standing[];
	},
	{ module, areaIds }: WorkedOut
): Promise<void> {
	const current = before?.task;
	if (!lines.some((l) => l.due)) {
		if (current) await ctx.db.delete(task).where(eq(task.id, current.id));
		return;
	}

	const ref = {
		id: step.id,
		programId: step.programId,
		position: step.position,
		title: titleOf(step)
	};
	const [subject, ...others] = new Set(lines.map((l) => l.subject));
	const says = {
		title: module.stepTitle(ref),
		sourceUrl: await module.stepSource(ctx, ref),
		areaId: !others.length && areaIds.has(subject) ? subject : null
	};
	const window = { dueStart: out.dueStart, dueEnd: out.dueEnd };
	if (current) {
		const next = current.pinned ? says : { ...says, ...window };
		if (differs(current, next)) {
			await ctx.db.update(task).set(next).where(eq(task.id, current.id));
		}
		return;
	}
	const taskId = randomUUID();
	await ctx.db.insert(task).values({
		id: taskId,
		...says,
		...window,
		notes: '',
		status: 'todo',
		origin: 'rule',
		// Only a step that was moved by hand, and had nothing due for a while, comes back moved.
		pinned: out.basis.byHand,
		createdAt: ctx.now
	});
	await ctx.db.update(occurrence).set({ taskId }).where(eq(occurrence.id, id));
}

/** Whether a row holds something other than what is to be stored in it. */
function differs(row: Record<string, unknown>, next: Record<string, unknown>): boolean {
	// As the database would give it back: what is undefined is not stored.
	const asStored = (value: unknown) =>
		value === undefined ? undefined : (JSON.parse(JSON.stringify(value)) as unknown);
	return Object.entries(next).some(
		([field, value]) => !isDeepStrictEqual(asStored(row[field]), asStored(value))
	);
}
