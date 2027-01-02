/** Gathers what a run is laid out from, and works it out. It may hold rows, but writes none. */
import { isDeepStrictEqual } from 'node:util';
import { asc, eq, inArray, type SQL } from 'drizzle-orm';
import type { PlainDate } from '../../dates';
import { asOfYearEnd, layOut } from '../../engine/layout';
import type {
	Finding,
	ItemFacts,
	LayoutInput,
	LayoutResult,
	LineOut,
	OccurrenceIn,
	OccurrenceOut
} from '../../engine/types';
import type { Ctx } from '../context';
import {
	area,
	event,
	findingChoice,
	occurrence,
	occurrenceLine,
	programItem,
	programStep,
	task
} from '../db/schema';
import type { MeasureRegistry } from '../engine/measures';
import { factsOf, type EngineModule, type ModuleRegistry } from '../engine/modules';
import { conditionsOf } from './run-conditions';
import { entriesFor } from './run-entries';
import type { Run } from './run-order';
import type { TaskRow } from './task-rows';
import { yardToday } from './yard-read';

export type Registries = { modules: ModuleRegistry; measures: MeasureRegistry };
export type StepRow = typeof programStep.$inferSelect;
export type ItemRow = typeof programItem.$inferSelect;
export type LineRow = typeof occurrenceLine.$inferSelect;
export type StoredOccurrence = typeof occurrence.$inferSelect & {
	task: TaskRow | null;
	lines: LineRow[];
};
/** A run worked out, beside what is stored of it. */
export type WorkedOut = {
	module: EngineModule;
	/** Every step and item the program has had, the removed ones too, in order. */
	steps: StepRow[];
	items: ItemRow[];
	/** As they are to be before the result is written: closed where that is due, and without `dropped`. */
	stored: StoredOccurrence[];
	/** The occurrences that are to close, by id, each with its lines as they last came out. */
	closing: Map<string, LineOut[]>;
	/** Those of them that lapsed, by id. What is still to do in them is to be skipped. */
	lapsed: Set<string>;
	/** Lines to do that are to go, whatever the layout says. */
	dropped: LineRow[];
	/** The areas there are, archived or not. */
	areaIds: Set<string>;
	result: LayoutResult;
};

/** What someone has just done to an occurrence, by its id, where that bears on how it is laid out. */
export type Acted = {
	/** Its lines were done, skipped or corrected. What is left out does not count as left to do. */
	actedOn?: string;
	/** Lines of it were put back, or the whole of its task. */
	putBack?: { id: string; wholeTask: boolean };
};

/** A step left untitled is stored with no title, and named after wherever it now is. */
export function titleOf(step: { title: string; position: number }): string {
	return step.title || `Step ${step.position}`;
}

/**
 * Lays a run out from everything stored that bears on it. `earlier` is the runs placed before it.
 * `toWrite` is for a result that will be stored: it holds the run's tasks, so that nobody closes or
 * moves one meanwhile, and closes the occurrences with nothing left to do.
 */
export async function workOut(
	ctx: Ctx,
	run: Run,
	module: EngineModule,
	earlier: string[],
	registries: Registries,
	toWrite = false,
	{ actedOn, putBack }: Acted = {}
): Promise<WorkedOut> {
	const today = await yardToday(ctx);
	if (toWrite) await holdTasks(ctx, run.id);
	const stored = await storedOccurrences(ctx, eq(occurrence.runId, run.id));
	const { steps, items } = await stepsAndItems(ctx, run.programId);
	const removed = removedItems(steps, items);
	const dropped = stored
		.filter(mayChange)
		.flatMap((o) => takeToDo(o, (l) => removed.has(l.itemId)));
	const areas = await ctx.db.select({ id: area.id, archivedAt: area.archivedAt }).from(area);
	const archived = new Set(areas.filter((a) => a.archivedAt).map((a) => a.id));

	const stepsIn = steps.filter((step) => belongs(step, run, stored, today));
	const settled = new Set(
		stored.flatMap((o) => o.lines.filter((l) => l.state !== 'todo').map((l) => l.itemId))
	);
	const itemsIn = stepsIn.flatMap((step) =>
		items.filter(
			(item) => item.stepId === step.id && (!removed.has(item.id) || settled.has(item.id))
		)
	);

	const facts = new Map<string, ItemFacts>();
	const refused: string[] = [];
	for (const { id, payload } of itemsIn) {
		const described = await factsOf(ctx, module, payload, run.programId);
		if (described) facts.set(id, described);
		else refused.push(id);
	}
	for (const [id, subjects] of await subjectsOfItems(ctx, refused)) {
		facts.set(id, { label: '', subjects, tags: [], contributions: [] });
	}
	for (const [id, found] of facts) {
		// A removed item is there for what it has done to count, and goes nowhere new.
		const subjects = removed.has(id)
			? []
			: [...new Set(found.subjects)].filter((s) => !archived.has(s));
		facts.set(id, { ...found, subjects });
	}

	const describedItems = (stepId: string) =>
		itemsIn.flatMap(({ id, stepId: of }) => {
			const found = facts.get(id);
			return of === stepId && found ? [{ id, facts: found }] : [];
		});
	const laidOut = stepsIn.map(({ id, trigger }) => ({ id, trigger, items: describedItems(id) }));
	const subjects = new Set([
		...[...facts.values()].flatMap((f) => f.subjects),
		...stored.flatMap((o) => o.lines.map((l) => l.subject))
	]);
	const runRef = { programId: run.programId, season: run.season };
	// The occurrences are filled in each time, since some may close on the way.
	const input: LayoutInput = {
		season: run.season,
		today,
		steps: laidOut,
		events: await eventsOf(ctx, run.season),
		occurrences: [],
		conditions: await conditionsOf(ctx, stepsIn, run.season, today, registries.measures),
		rules: await module.rules(ctx, runRef),
		choices: await ctx.db
			.select({
				itemId: findingChoice.itemId,
				ruleKey: findingChoice.ruleKey,
				subject: findingChoice.subject
			})
			.from(findingChoice)
			.where(inArray(findingChoice.itemId, [...facts.keys()])),
		entries: await entriesFor(ctx, run, module, [...subjects], earlier, today, registries.modules),
		pairs: laidOut.flatMap((step) => pairsIn(step.items, refused, module)),
		moduleFindings: refused.flatMap((id) => refusedFindings(id, facts.get(id)?.subjects ?? []))
	};

	// The occurrence that is to stay where it is, as if it had been put there by hand.
	let keptInPlace: string | undefined;
	const layOutNow = async () => {
		const occurrences = stored.map((o) => toOccurrenceIn(o, o.id === keptInPlace));
		const now = { ...input, occurrences };
		const atYearEnd = asOfYearEnd(now);
		return layOutAsJudged(now, atYearEnd ? await layOutAsJudged(atYearEnd) : undefined);
	};
	const layOutAsJudged = async (given: LayoutInput, atYearEnd?: LayoutResult) => {
		let result = layOut(given, atYearEnd);
		if (!module.findings) return result;
		// The module judges lines on their days, which are not known until they are laid out. What it
		// leaves out can move the steps after, and it is then asked again. Those after the first are
		// settled after the second and so on, so there is no need to ask more often than that.
		for (let asked = 0; asked <= laidOut.length; asked++) {
			const lines = linesToJudge(result);
			const found = await module.findings(ctx, runRef, lines);
			const moduleFindings = [...given.moduleFindings, ...found];
			result = layOut({ ...given, moduleFindings }, atYearEnd);
			if (isDeepStrictEqual(linesToJudge(result).map(dayOf), lines.map(dayOf))) break;
		}
		return result;
	};
	let result = await layOutNow();
	const closing: WorkedOut['closing'] = new Map();
	const lapsed: WorkedOut['lapsed'] = new Set();
	while (toWrite) {
		const back = stored.find((o) => o.id === putBack?.id);
		if (back && !keptInPlace && !hasDue(back, result)) {
			// Nobody should lose a task they put back, or see a line they put back skipped again at once
			// because its year is over.
			const wouldLapse = result.occurrences.some((out) => isOf(out, back) && out.lapsed);
			if (putBack?.wholeTask || wouldLapse) {
				keptInPlace = back.id;
				result = await layOutNow();
				continue;
			}
		}
		const isLapsed = (o: StoredOccurrence) =>
			mayChange(o) && result.occurrences.some((out) => isOf(out, o) && out.lapsed);
		const finished = stored.filter(
			(o) => o.state === 'open' && (isLapsed(o) || isFinished(o, result, o.id === actedOn))
		);
		if (!finished.length) break;
		for (const o of finished) {
			const out = result.occurrences.find((out) => isOf(out, o) && !out.remove);
			const lines = out?.lines ?? [];
			// What is left out stays in it, still to do, as when someone does the whole task.
			dropped.push(...takeToDo(o, (l) => !lines.some((out) => isSameLine(out, l))));
			if (out?.lapsed) {
				lapsed.add(o.id);
				// The days it has are from when the steps before it may still have been waited for.
				const { expectedOn, dueStart, dueEnd, basis } = out;
				Object.assign(o, { expectedOn, dueStart, dueEnd, basis });
			}
			close(o, today);
			closing.set(o.id, lines);
		}
		// Later steps count from the day one was closed, and a rest starts then.
		result = await layOutNow();
	}
	const areaIds = new Set(areas.map((a) => a.id));
	return { module, steps, items, stored, closing, lapsed, dropped, areaIds, result };
}

/** Whether a layout may change an occurrence. A task someone has closed stays, and its step with it. */
export function mayChange({ state, task }: StoredOccurrence): boolean {
	return state === 'open' && (!task || task.status === 'todo');
}

export function isOf(out: OccurrenceOut, stored: StoredOccurrence): boolean {
	return out.stepId === stored.stepId && out.number === stored.number;
}

/** Whether someone moved it, or put it back where it was. Without a task, its basis says so. */
export function isPlacedByHand({ task, basis }: StoredOccurrence): boolean {
	return task ? task.pinned : basis.byHand;
}

/** Whether anything in an open occurrence will be due. One that has lost its day is as it was. */
export function hasDue(stored: StoredOccurrence, { occurrences }: LayoutResult): boolean {
	const out = occurrences.find((o) => isOf(o, stored));
	return out ? out.due : stored.lines.some((l) => l.state === 'todo' && !l.leftOut);
}

function linesToJudge({ occurrences }: LayoutResult): LineOut[] {
	return occurrences.filter((o) => !o.remove).flatMap((o) => o.lines);
}

function dayOf({ itemId, subject, on }: LineOut) {
	return { itemId, subject, on };
}

type LineKey = { itemId: string; subject: string };
export function isSameLine(a: LineKey, b: LineKey): boolean {
	return a.itemId === b.itemId && a.subject === b.subject;
}

/** The items that have left the program, themselves or with their step. */
function removedItems(steps: StepRow[], items: ItemRow[]): Set<string> {
	const removedSteps = new Set(steps.filter((s) => s.removedAt).map((s) => s.id));
	return new Set(items.filter((i) => i.removedAt || removedSteps.has(i.stepId)).map((i) => i.id));
}

/** Takes lines still to do out of an occurrence, and gives them back. */
function takeToDo(
	stored: StoredOccurrence,
	which: (line: LineRow) => boolean = () => true
): LineRow[] {
	const taken = stored.lines.filter((l) => l.state === 'todo' && which(l));
	stored.lines = stored.lines.filter((l) => !taken.includes(l));
	return taken;
}

/**
 * Whether an open occurrence has lines and will have none left to do once the result is stored. One
 * that is left out is still to do, since someone may yet say to keep it, unless they have just acted
 * on the rest.
 */
function isFinished(stored: StoredOccurrence, result: LayoutResult, actedOn: boolean): boolean {
	const settled = stored.lines.filter((l) => l.state !== 'todo');
	if (!settled.length) return false;
	const out = result.occurrences.find((o) => isOf(o, stored));
	const isUndated = result.undated.some((u) => u.stepId === stored.stepId);
	if (!mayChange(stored) || (!out && isUndated)) return settled.length === stored.lines.length;
	if (!out || out.remove) return true;
	return out.lines.every(
		(line) => (actedOn && line.leftOut) || settled.some((l) => isSameLine(l, line))
	);
}

/** Closes an occurrence: done on the day of its last line done, or skipped today if none was. */
export function close(stored: StoredOccurrence, today: PlainDate): void {
	const done = stored.lines.filter((l) => l.state === 'done');
	const lastDone = done.reduce<PlainDate | null>(
		(last, { doneOn }) => (doneOn && (!last || doneOn > last) ? doneOn : last),
		null
	);
	stored.state = done.length ? 'done' : 'skipped';
	stored.closedOn = lastDone ?? today;
	if (stored.task?.pinned) {
		// It closes where it was last put by hand, which may not have been laid out since.
		const { dueStart, dueEnd } = stored.task;
		Object.assign(stored, { expectedOn: dueStart, dueStart, dueEnd });
	}
}

/** Holds the tasks of a run until the transaction ends. */
async function holdTasks(ctx: Ctx, runId: string): Promise<void> {
	const ids = ctx.db
		.select({ id: occurrence.taskId })
		.from(occurrence)
		.where(eq(occurrence.runId, runId));
	await ctx.db
		.select({ id: task.id })
		.from(task)
		.where(inArray(task.id, ids))
		.orderBy(asc(task.id))
		.for('update');
}

/**
 * Whether a run has a place for a step. A removed one stays where something of it was done or
 * skipped. A year that is over keeps the steps it had: one added since was never meant for it.
 */
function belongs(step: StepRow, run: Run, stored: StoredOccurrence[], today: PlainDate): boolean {
	const own = stored.filter((o) => o.stepId === step.id);
	if (step.removedAt) {
		return own.some((o) => o.state !== 'open' || o.lines.some((l) => l.state !== 'todo'));
	}
	return run.season >= Number(today.slice(0, 4)) || own.length > 0;
}

/** Occurrences as they stand, each with its task and its lines. */
export async function storedOccurrences(ctx: Ctx, where: SQL): Promise<StoredOccurrence[]> {
	const rows = await ctx.db
		.select({ occurrence, task })
		.from(occurrence)
		.leftJoin(task, eq(task.id, occurrence.taskId))
		.where(where)
		.orderBy(asc(occurrence.number), asc(occurrence.id));
	const lines = await ctx.db
		.select()
		.from(occurrenceLine)
		.where(
			inArray(
				occurrenceLine.occurrenceId,
				rows.map((row) => row.occurrence.id)
			)
		)
		.orderBy(asc(occurrenceLine.position), asc(occurrenceLine.id));
	return rows.map((row) => ({
		...row.occurrence,
		task: row.task,
		lines: lines.filter((l) => l.occurrenceId === row.occurrence.id)
	}));
}

async function stepsAndItems(ctx: Ctx, programId: string) {
	const steps = await ctx.db
		.select()
		.from(programStep)
		.where(eq(programStep.programId, programId))
		.orderBy(asc(programStep.position), asc(programStep.id));
	const items = await ctx.db
		.select()
		.from(programItem)
		.where(
			inArray(
				programItem.stepId,
				steps.map((step) => step.id)
			)
		)
		.orderBy(asc(programItem.position), asc(programItem.id));
	return { steps, items };
}

/** An item its module cannot describe goes where its lines already are, in any run. */
async function subjectsOfItems(ctx: Ctx, itemIds: string[]): Promise<Map<string, string[]>> {
	const rows = await ctx.db
		.selectDistinct({ itemId: occurrenceLine.itemId, subject: occurrenceLine.subject })
		.from(occurrenceLine)
		.where(inArray(occurrenceLine.itemId, itemIds))
		.orderBy(asc(occurrenceLine.itemId), asc(occurrenceLine.subject));
	return new Map(
		itemIds.map((id) => [id, rows.filter((row) => row.itemId === id).map((row) => row.subject)])
	);
}

function toOccurrenceIn(stored: StoredOccurrence, keptInPlace: boolean): OccurrenceIn {
	const { stepId, number, state, closedOn, expectedOn, baselineExpectedOn } = stored;
	const pinned = keptInPlace || isPlacedByHand(stored);
	// The task is what gets moved by hand, so the window it was given is on the task.
	const { dueStart, dueEnd } = pinned && stored.task ? stored.task : stored;
	return {
		stepId,
		number,
		state,
		closedOn,
		expectedOn,
		dueStart,
		dueEnd,
		baselineExpectedOn,
		pinned,
		lines: stored.lines.map(({ itemId, subject, state, doneOn, facts }) => ({
			itemId,
			subject,
			state,
			doneOn,
			...(state === 'done' && facts && { facts })
		}))
	};
}

/**
 * The season's yearly events, by series. Every series there is lasts one day, so its start is the
 * whole of it.
 */
async function eventsOf(ctx: Ctx, season: number): Promise<LayoutInput['events']> {
	const rows = await ctx.db.select().from(event).where(eq(event.year, season));
	return Object.fromEntries(
		rows.map(({ kind, series, expectedStart, actualStart, expectedBy }) => [
			kind === 'milestone' ? series : kind,
			{ expected: expectedStart, actual: actualStart, expectedBy }
		])
	);
}

/** The pairs in a step that the module says are worth an answer. */
function pairsIn(
	items: { id: string; facts: ItemFacts }[],
	refused: string[],
	module: EngineModule
): [string, string][] {
	const known = items.filter((item) => !refused.includes(item.id));
	return known.flatMap((a, i) =>
		known
			.slice(i + 1)
			.filter((b) => module.pairs?.(a.facts, b.facts))
			.map((b): [string, string] => [a.id, b.id])
	);
}

function refusedFindings(itemId: string, subjects: string[]): Finding[] {
	return subjects.map((subject) => ({
		ruleKey: 'engine:payload',
		kind: 'module',
		effect: 'warning',
		itemId,
		subject,
		reason: 'This item no longer fits what the module expects. Edit it.',
		sourceUrl: '',
		figures: {},
		kept: false
	}));
}
