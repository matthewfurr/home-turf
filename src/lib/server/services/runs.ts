/** Runs: a program in one year, kept in line as occurrences, lines and ordinary tasks. */
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { PlainDate } from '../../dates';
import { seriesFor } from '../../engine/triggers';
import type { Basis, Finding, LayoutResult, Total } from '../../engine/types';
import { isStorableText } from '../../schemas/text';
import { AppError, type Ctx } from '../context';
import { event, occurrence, occurrenceLine, program, programRun, programStep } from '../db/schema';
import { measures, type MeasureRegistry } from '../engine/measures';
import { factsOf, findModule, modules, type ModuleRegistry } from '../engine/modules';
import { titleOf, workOut, type LineRow, type Registries } from './run-inputs';
import { findRun, placedBefore, placingOrder, runsInOrder, type Run } from './run-order';
import { writeRun } from './run-writes';
import { yardToday } from './yard-read';

export type RunView = {
	programId: string;
	season: number;
	occurrences: {
		id: string;
		stepId: string;
		title: string;
		number: number;
		state: 'open' | 'done' | 'skipped';
		closedOn: PlainDate | null;
		expectedOn: PlainDate;
		dueStart: PlainDate;
		dueEnd: PlainDate;
		baselineExpectedOn: PlainDate;
		baselineStart: PlainDate;
		baselineEnd: PlainDate;
		basis: Basis;
		taskId: string | null;
		/** False once its step has been deleted. */
		inProgram: boolean;
		lines: {
			id: string;
			itemId: string;
			subject: string;
			label: string;
			payload: unknown;
			state: 'todo' | 'done' | 'skipped';
			doneOn: PlainDate | null;
			details: Record<string, unknown>;
			leftOut: boolean;
			findings: Finding[];
		}[];
	}[];
	undated: LayoutResult['undated'];
	totals: Total[];
};
type LayOutOptions = {
	/** Takes the days as they now come out as the best case, for when the program has changed. */
	rebase?: boolean;
	/** Lays out every other run that shares a subject as well. On unless turned off. */
	cascade?: boolean;
	/**
	 * The occurrence whose lines someone has just done, skipped or corrected. What is left out no
	 * longer holds it open: if nothing else in it is left to do, it closes.
	 */
	actedOn?: string;
};

/** Makes the year's run of every program that is not archived, where there is none. */
export async function ensureRuns(ctx: Ctx, year: number): Promise<void> {
	const missing = await ctx.db
		.select({ programId: program.id })
		.from(program)
		.leftJoin(programRun, and(eq(programRun.programId, program.id), eq(programRun.season, year)))
		.where(and(isNull(program.archivedAt), isNull(programRun.id)))
		.orderBy(asc(program.createdAt), asc(program.id));
	if (!missing.length) return;
	await ctx.db
		.insert(programRun)
		.values(missing.map(({ programId }) => ({ id: randomUUID(), programId, season: year })))
		// Another request can have made it meanwhile.
		.onConflictDoNothing();
}

/** Brings a run in line with its program, its readings and everything else that bears on it. */
export async function layOutRun(
	ctx: Ctx,
	runId: string,
	opts: LayOutOptions = {},
	registry: ModuleRegistry = modules,
	measureRegistry: MeasureRegistry = measures
): Promise<void> {
	await layOutRuns(ctx, [runId], opts, { modules: registry, measures: measureRegistry });
}

/** The same for each run of a program that can still change. */
export async function layOutProgram(
	ctx: Ctx,
	programId: string,
	opts: LayOutOptions = {},
	registry: ModuleRegistry = modules,
	measureRegistry: MeasureRegistry = measures
): Promise<void> {
	const own = (await runsInOrder(ctx)).filter((run) => run.programId === programId);
	await layOutRuns(
		ctx,
		own.map((run) => run.id),
		opts,
		{ modules: registry, measures: measureRegistry }
	);
}

/** Lays out every run that can still change, each in a transaction of its own. */
export async function layOutAll(
	ctx: Ctx,
	registry: ModuleRegistry = modules,
	measureRegistry: MeasureRegistry = measures
): Promise<void> {
	for (const { id } of await runsInOrder(ctx)) {
		await layOutRun(ctx, id, { cascade: false }, registry, measureRegistry);
	}
}

/** Lays out the runs with a step that follows a yearly event, for when its dates have changed. */
export async function layOutRunsFollowing(
	ctx: Ctx,
	eventId: string,
	registry: ModuleRegistry = modules,
	measureRegistry: MeasureRegistry = measures
): Promise<void> {
	const [changed] = await ctx.db.select().from(event).where(eq(event.id, eventId));
	// No step can name an event the household added: it does not come round each year.
	if (!changed || changed.year === null) return;
	const series = changed.kind === 'milestone' ? changed.series : changed.kind;
	const steps = await ctx.db
		.select({ programId: programStep.programId, trigger: programStep.trigger })
		.from(programStep)
		.where(isNull(programStep.removedAt));
	const following = new Set(
		steps.filter((s) => seriesFor(s.trigger) === series).map((s) => s.programId)
	);
	if (!following.size) return;
	const runs = (await runsInOrder(ctx)).filter(
		(run) => run.season === changed.year && following.has(run.programId)
	);
	await layOutRuns(
		ctx,
		runs.map((run) => run.id),
		{},
		{ modules: registry, measures: measureRegistry }
	);
}

/**
 * Lays out the runs named and, unless told not to, every other run that shares a subject with them:
 * what one has done counts for all the others, and what it plans for those placed after it. One
 * pass, in the order they are placed, does each of them once. A run placed earlier cannot be
 * changed by what the pass does to a later one, so none has to be gone back to.
 */
async function layOutRuns(
	ctx: Ctx,
	runIds: string[],
	{ rebase = false, cascade = true, actedOn }: LayOutOptions,
	registries: Registries
): Promise<void> {
	if (!runIds.length) return;
	await ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		await holdRuns(inTx, cascade ? undefined : runIds);
		// Read only now, so that whatever another change did while this one waited is seen.
		const order = await runsInOrder(inTx, runIds);
		// From the start, so that runs placed before the ones named are reached too.
		const touched = new Set(await subjectsOf(inTx, runIds));
		for (const run of order) {
			const named = runIds.includes(run.id);
			if (!named && !cascade) continue;
			const before = await subjectsOf(inTx, [run.id]);
			if (!named && !before.some((subject) => touched.has(subject))) continue;
			if (!run.archived) {
				await layOutOne(inTx, run, placedBefore(run, order), named && rebase, registries, actedOn);
			}
			for (const subject of [...before, ...(await subjectsOf(inTx, [run.id]))]) {
				touched.add(subject);
			}
		}
	});
}

/**
 * Holds every run, or only those named, until the transaction ends. They are always taken in the
 * order they are placed, so that two changes at once wait for each other and never each for the
 * other. A layout that goes on to other runs holds them all from the start, since which ones it
 * reaches is only known on the way.
 *
 * Any caller that will end in a layout must take this, for every run, before it locks any
 * occurrence or task row: a layout holds the runs first and their tasks after. The whole order is
 * the yard, then events, then runs, then tasks.
 */
export async function holdRuns(ctx: Ctx, ids?: string[]): Promise<void> {
	await ctx.db
		.select({ id: programRun.id })
		.from(programRun)
		.innerJoin(program, eq(program.id, programRun.programId))
		.where(ids && inArray(programRun.id, ids))
		.orderBy(...placingOrder)
		.for('update', { of: programRun });
}

async function subjectsOf(ctx: Ctx, runIds: string[]): Promise<string[]> {
	const rows = await ctx.db
		.selectDistinct({ subject: occurrenceLine.subject })
		.from(occurrenceLine)
		.innerJoin(occurrence, eq(occurrence.id, occurrenceLine.occurrenceId))
		.where(inArray(occurrence.runId, runIds));
	return rows.map((row) => row.subject);
}

async function layOutOne(
	ctx: Ctx,
	run: Run,
	earlier: string[],
	rebase: boolean,
	registries: Registries,
	actedOn?: string
): Promise<void> {
	const module = findModule(registries.modules, run.module);
	// A module that is gone may have left programs behind. What they planned stays as it was.
	if (!module) return;
	const workedOut = await workOut(ctx, run, module, earlier, registries, true, actedOn);
	await writeRun(ctx, run, workedOut, rebase);
}

/** A run as it stands, with what is undated and what each limit has come to worked out afresh. */
export async function readRun(
	ctx: Ctx,
	programId: string,
	season: number,
	registry: ModuleRegistry = modules,
	measureRegistry: MeasureRegistry = measures
): Promise<RunView> {
	const run = isStorableText(programId) ? await findRun(ctx, programId, season) : null;
	if (!run) throw new AppError('not_found', 'There is no such run.');
	const module = findModule(registry, run.module);
	if (!module) throw new AppError('not_found', 'There is no such module.');
	const earlier = placedBefore(run, await runsInOrder(ctx, [run.id]));
	const registries = { modules: registry, measures: measureRegistry };
	const { steps, items, stored, result } = await workOut(ctx, run, module, earlier, registries);

	const labelOf = async ({ facts, payload, itemId, details }: LineRow) =>
		(facts ?? (await factsOf(ctx, module, payload, programId, details)))?.label ??
		`Item ${items.find((item) => item.id === itemId)!.position}`;
	const occurrences: RunView['occurrences'] = [];
	for (const step of steps) {
		for (const own of stored.filter((o) => o.stepId === step.id)) {
			const { id, stepId, number, state, closedOn, expectedOn, dueStart, dueEnd } = own;
			const { baselineExpectedOn, baselineStart, baselineEnd, basis, taskId } = own;
			const lines: RunView['occurrences'][number]['lines'] = [];
			for (const line of own.lines) {
				const { id, itemId, subject, payload, state, doneOn, details, leftOut, findings } = line;
				const label = await labelOf(line);
				lines.push({
					id,
					itemId,
					subject,
					label,
					payload,
					state,
					doneOn,
					details,
					leftOut,
					findings
				});
			}
			occurrences.push({
				id,
				stepId,
				title: titleOf(step),
				number,
				state,
				closedOn,
				expectedOn,
				dueStart,
				dueEnd,
				baselineExpectedOn,
				baselineStart,
				baselineEnd,
				basis,
				taskId,
				inProgram: !step.removedAt,
				lines
			});
		}
	}
	return { programId, season, occurrences, undated: result.undated, totals: result.totals };
}

/** This year's run of a program, or null if it has none. */
export async function readCurrentRun(
	ctx: Ctx,
	programId: string,
	registry: ModuleRegistry = modules,
	measureRegistry: MeasureRegistry = measures
): Promise<RunView | null> {
	const season = Number((await yardToday(ctx)).slice(0, 4));
	if (!(await findRun(ctx, programId, season))) return null;
	return readRun(ctx, programId, season, registry, measureRegistry);
}
