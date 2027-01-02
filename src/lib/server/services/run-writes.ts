/** Writes a run that has been worked out: its occurrences, their lines, and a task for each. */
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { LineOut, OccurrenceOut } from '../../engine/types';
import type { Ctx } from '../context';
import { occurrence, occurrenceLine, task } from '../db/schema';
import type { EngineModule, LineChange } from '../engine/modules';
import {
	hasDue,
	isOf,
	isSameLine,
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
	const { module, steps, stored, closing, lapsed, dropped, result } = workedOut;
	await deleteLines(ctx, dropped);

	const undated = new Set(result.undated.map((u) => u.stepId));
	for (const before of stored) {
		const closedWith = closing.get(before.id);
		if (closedWith) {
			await writeLines(ctx, before.id, closedWith, before.lines, workedOut);
			if (lapsed.has(before.id)) await skipRest(ctx, before.id, module);
			await writeClosed(ctx, before);
		}
		if (!mayChange(before)) continue;
		const out = result.occurrences.find((o) => isOf(o, before));
		if (out ? out.remove : !undated.has(before.stepId)) {
			if (before.task) await ctx.db.delete(task).where(eq(task.id, before.task.id));
			await ctx.db.delete(occurrence).where(eq(occurrence.id, before.id));
		} else if (!out && !hasDue(before, result)) {
			// One whose step has lost its day keeps the one it had: it is the best that is known.
			await takeTaskAway(ctx, before);
		}
	}
	for (const out of result.occurrences) {
		const step = steps.find((s) => s.id === out.stepId)!;
		const before = stored.find((o) => isOf(out, o));
		// What is done or skipped stays as it was, and a deleted step starts nothing new.
		if (out.remove || (before ? !mayChange(before) : step.removedAt)) continue;
		const { id, subjects } = await writeOccurrence(ctx, run, out, before, rebase, workedOut);
		await writeTask(ctx, { id, before, out, step, subjects }, workedOut);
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
	const { id, state, closedOn, expectedOn, dueStart, dueEnd, basis, task } = closed;
	await ctx.db
		.update(occurrence)
		.set({ state, closedOn, expectedOn, dueStart, dueEnd, basis })
		.where(eq(occurrence.id, id));
	if (state !== 'open' && task?.status === 'todo') {
		await closeTaskRow(ctx, task, state, closedOn!, details);
	}
}

/** Takes an occurrence's task away. The note on it is kept for the next one it is given. */
async function takeTaskAway(ctx: Ctx, { id, task: current }: StoredOccurrence): Promise<void> {
	if (!current) return;
	await ctx.db
		.update(occurrence)
		.set({ taskId: null, taskNotes: current.notes || null })
		.where(eq(occurrence.id, id));
	await ctx.db.delete(task).where(eq(task.id, current.id));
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

/** Stores a change to a line, and tells the module so that it can keep its own records in step. */
export async function changeLine(
	ctx: Ctx,
	module: EngineModule | undefined,
	line: LineRow,
	kind: LineChange['kind'],
	changes: Partial<LineRow>
): Promise<void> {
	await ctx.db.update(occurrenceLine).set(changes).where(eq(occurrenceLine.id, line.id));
	Object.assign(line, changes);
	const { id: lineId, itemId, subject, payload, doneOn: on, details } = line;
	await module?.onLine(ctx, { kind, lineId, itemId, subject, payload, on, details });
}

/** Skips what is still to do in an occurrence, as skipping its task would. */
async function skipRest(ctx: Ctx, occurrenceId: string, module: EngineModule): Promise<void> {
	const rest = await ctx.db
		.select()
		.from(occurrenceLine)
		.where(and(eq(occurrenceLine.occurrenceId, occurrenceId), eq(occurrenceLine.state, 'todo')))
		.orderBy(asc(occurrenceLine.position), asc(occurrenceLine.id));
	for (const line of rest) await changeLine(ctx, module, line, 'skipped', { state: 'skipped' });
}

/** Stores an open occurrence and its lines as they came out. Gives what its lines go on. */
async function writeOccurrence(
	ctx: Ctx,
	run: Run,
	out: OccurrenceOut,
	before: StoredOccurrence | undefined,
	rebase: boolean,
	workedOut: WorkedOut
): Promise<{ id: string; subjects: string[] }> {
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
		return { id, subjects: await writeLines(ctx, id, out.lines, [], workedOut) };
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
		subjects: await writeLines(ctx, before.id, out.lines, before.lines, workedOut)
	};
}

/**
 * Stores an occurrence's lines to do, and gives what each of its lines goes on. Ones done or skipped
 * are left as they are.
 */
async function writeLines(
	ctx: Ctx,
	occurrenceId: string,
	outs: LineOut[],
	before: LineRow[],
	{ items }: WorkedOut
): Promise<string[]> {
	const settled = before.filter((l) => l.state !== 'todo');
	const subjects = settled.map((l) => l.subject);

	// Those keep their places, and the lines to do are numbered around them.
	const taken = new Set(settled.map((l) => l.position));
	let position = 0;
	for (const out of outs) {
		if (settled.some((l) => isSameLine(l, out))) continue;
		do position++;
		while (taken.has(position));
		const { itemId, subject, leftOut, findings } = out;
		const { payload } = items.find((item) => item.id === itemId)!;
		const next = { position, payload, leftOut, findings };
		const stored = before.find((l) => isSameLine(l, out));
		if (!stored) {
			await ctx.db
				.insert(occurrenceLine)
				.values({ id: randomUUID(), occurrenceId, itemId, subject, state: 'todo', ...next });
		} else if (differs(stored, next)) {
			await ctx.db.update(occurrenceLine).set(next).where(eq(occurrenceLine.id, stored.id));
		}
		subjects.push(subject);
	}
	await deleteLines(
		ctx,
		before.filter((l) => l.state === 'todo' && !outs.some((out) => isSameLine(l, out)))
	);
	return subjects;
}

/**
 * Gives an open occurrence its task, or takes it away when nothing in it is due. One that was put
 * where it is by hand keeps it all the same: what is left out, and could be kept, is reached from it.
 */
async function writeTask(
	ctx: Ctx,
	{
		id,
		before,
		out,
		step,
		subjects
	}: {
		id: string;
		before?: StoredOccurrence;
		out: OccurrenceOut;
		step: StepRow;
		subjects: string[];
	},
	{ module, areaIds }: WorkedOut
): Promise<void> {
	const current = before?.task;
	const pinned = out.basis.byHand;
	if (!out.due && !pinned) {
		if (before) await takeTaskAway(ctx, before);
		return;
	}

	const ref = {
		id: step.id,
		programId: step.programId,
		position: step.position,
		title: titleOf(step)
	};
	const [subject, ...others] = new Set(subjects);
	const says = {
		title: module.stepTitle(ref),
		sourceUrl: await module.stepSource(ctx, ref),
		areaId: !others.length && areaIds.has(subject) ? subject : null
	};
	const window = { dueStart: out.dueStart, dueEnd: out.dueEnd };
	if (current) {
		const next = { ...says, ...window, pinned };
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
		notes: before?.taskNotes ?? '',
		status: 'todo',
		origin: 'rule',
		pinned,
		createdAt: ctx.now
	});
	await ctx.db.update(occurrence).set({ taskId, taskNotes: null }).where(eq(occurrence.id, id));
}

/** Whether a row holds something other than what is to be stored in it. */
export function differs(row: Record<string, unknown>, next: Record<string, unknown>): boolean {
	// As the database would give it back: what is undefined is not stored.
	const asStored = (value: unknown) =>
		value === undefined ? undefined : (JSON.parse(JSON.stringify(value)) as unknown);
	return Object.entries(next).some(
		([field, value]) => !isDeepStrictEqual(asStored(row[field]), asStored(value))
	);
}
