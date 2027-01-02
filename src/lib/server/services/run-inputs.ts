/** Gathers what a run is laid out from, and works it out. Nothing here writes. */
import { and, asc, between, eq, gte, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { addDays, type PlainDate } from '../../dates';
import { layOut } from '../../engine/layout';
import type {
	Entry,
	Finding,
	ItemFacts,
	LayoutInput,
	LayoutResult,
	OccurrenceIn,
	Trigger
} from '../../engine/types';
import type { Ctx } from '../context';
import {
	area,
	event,
	findingChoice,
	occurrence,
	occurrenceLine,
	program,
	programItem,
	programRun,
	programStep,
	task
} from '../db/schema';
import type { MeasureRegistry } from '../engine/measures';
import { findModule, type EngineModule, type ModuleRegistry } from '../engine/modules';
import type { TaskRow } from './task-rows';
import { yardToday } from './yard-read';

export type Registries = { modules: ModuleRegistry; measures: MeasureRegistry };
/** A run, with what its program says of it. */
export type Run = {
	id: string;
	programId: string;
	season: number;
	module: string;
	archived: boolean;
};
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
	stored: StoredOccurrence[];
	/** The areas there are, archived or not. */
	areaIds: Set<string>;
	result: LayoutResult;
};

type Whenever = Extract<Trigger, { kind: 'whenever' }>;

/** A step left untitled is stored with no title, and named after wherever it now is. */
export function titleOf(step: { title: string; position: number }): string {
	return step.title || `Step ${step.position}`;
}

const runColumns = {
	id: programRun.id,
	programId: programRun.programId,
	season: programRun.season,
	module: program.module,
	archived: sql<boolean>`${program.archivedAt} is not null`
};
/** Which run is placed before which, where they compete: the older program's, then the earlier year's. */
export const placingOrder = [asc(program.createdAt), asc(program.id), asc(programRun.season)];

/**
 * The runs that can still change, in the order they are placed: those of this year and later, and
 * earlier ones with a step still open. Archived programs' are left out. `also` names runs wanted
 * whatever their state.
 */
export async function runsInOrder(ctx: Ctx, also: string[] = []): Promise<Run[]> {
	const thisYear = Number((await yardToday(ctx)).slice(0, 4));
	const open = ctx.db
		.select({ runId: occurrence.runId })
		.from(occurrence)
		.where(eq(occurrence.state, 'open'));
	return ctx.db
		.select(runColumns)
		.from(programRun)
		.innerJoin(program, eq(program.id, programRun.programId))
		.where(
			or(
				and(
					isNull(program.archivedAt),
					or(gte(programRun.season, thisYear), inArray(programRun.id, open))
				),
				inArray(programRun.id, also)
			)
		)
		.orderBy(...placingOrder);
}

export async function findRun(ctx: Ctx, programId: string, season: number): Promise<Run | null> {
	const [row] = await ctx.db
		.select(runColumns)
		.from(programRun)
		.innerJoin(program, eq(program.id, programRun.programId))
		.where(and(eq(programRun.programId, programId), eq(programRun.season, season)));
	return row ?? null;
}

/** The ids of the runs placed before one, which have first call on what the rules allow. */
export function placedBefore(run: Run, order: Run[]): string[] {
	const at = order.findIndex((other) => other.id === run.id);
	return order.slice(0, Math.max(at, 0)).flatMap((other) => (other.archived ? [] : [other.id]));
}

/** What the module makes of a payload, or null when it no longer fits what the module expects. */
export async function factsOf(
	ctx: Ctx,
	module: EngineModule,
	payload: unknown,
	programId: string
): Promise<ItemFacts | null> {
	const parsed = await module.payload.safeParseAsync(payload);
	return parsed.success ? module.describe(ctx, parsed.data, programId) : null;
}

/** Lays a run out from everything stored that bears on it. `earlier` is the runs placed before it. */
export async function workOut(
	ctx: Ctx,
	run: Run,
	module: EngineModule,
	earlier: string[],
	registries: Registries
): Promise<WorkedOut> {
	const today = await yardToday(ctx);
	const stored = await storedOccurrences(ctx, run.id);
	const { steps, items } = await stepsAndItems(ctx, run.programId);
	const areas = await ctx.db.select({ id: area.id, archivedAt: area.archivedAt }).from(area);
	const archived = new Set(areas.filter((a) => a.archivedAt).map((a) => a.id));

	const stepsIn = steps.filter((step) => belongs(step, run, stored, today));
	const settled = new Set(
		stored.flatMap((o) => o.lines.filter((l) => l.state !== 'todo').map((l) => l.itemId))
	);
	const itemsIn = stepsIn.flatMap((step) =>
		items.filter(
			(item) =>
				item.stepId === step.id && ((!item.removedAt && !step.removedAt) || settled.has(item.id))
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
		const subjects = [...new Set(found.subjects)].filter((s) => !archived.has(s));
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
	const input: LayoutInput = {
		season: run.season,
		today,
		steps: laidOut,
		events: await eventsOf(ctx, run.season),
		occurrences: stored.map(toOccurrenceIn),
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

	let result = layOut(input);
	if (module.findings) {
		// The module judges lines on their days, which are not known until they are laid out.
		const lines = result.occurrences.filter((o) => !o.remove).flatMap((o) => o.lines);
		const found = await module.findings(ctx, runRef, lines);
		result = layOut({ ...input, moduleFindings: [...input.moduleFindings, ...found] });
	}
	return { module, steps, items, stored, areaIds: new Set(areas.map((a) => a.id)), result };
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

async function storedOccurrences(ctx: Ctx, runId: string): Promise<StoredOccurrence[]> {
	const rows = await ctx.db
		.select({ occurrence, task })
		.from(occurrence)
		.leftJoin(task, eq(task.id, occurrence.taskId))
		.where(eq(occurrence.runId, runId))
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

function toOccurrenceIn(stored: StoredOccurrence): OccurrenceIn {
	const { stepId, number, state, closedOn, expectedOn, baselineExpectedOn } = stored;
	// A step with nothing left to do has no task, and its basis then remembers that it was moved.
	const pinned = stored.task ? stored.task.pinned : stored.basis.byHand;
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

/** Whether what each `whenever` step waits for holds. Only this year's run can be set off today. */
async function conditionsOf(
	ctx: Ctx,
	steps: StepRow[],
	season: number,
	today: PlainDate,
	registry: MeasureRegistry
): Promise<Record<string, boolean>> {
	if (season !== Number(today.slice(0, 4))) return {};
	const conditions: Record<string, boolean> = {};
	for (const { id, trigger, removedAt } of steps) {
		// A step that has left the program is not set off again.
		if (trigger.kind !== 'whenever' || removedAt) continue;
		const reading = await readingOver(ctx, trigger, today, registry);
		conditions[id] =
			reading !== null &&
			(trigger.below === undefined || reading < trigger.below) &&
			(trigger.above === undefined || reading > trigger.above);
	}
	return conditions;
}

/**
 * The sum or mean of a reading over the days before today. Null if any of them has none, since what
 * is missing could be what decides it.
 */
async function readingOver(
	ctx: Ctx,
	{ measure, lookbackDays, aggregate }: Whenever,
	today: PlainDate,
	registry: MeasureRegistry
): Promise<number | null> {
	if (!Object.hasOwn(registry, measure)) return null;
	const from = addDays(today, -lookbackDays);
	const days = await registry[measure].daily(ctx, from, addDays(today, -1));
	if (days.length < lookbackDays) return null;
	const sum = days.reduce((total, day) => total + day.value, 0);
	return aggregate === 'sum' ? sum : sum / days.length;
}

/**
 * What else counts on the subjects, from the year before the run's to the year after: what was done
 * outside any program, what any other run has done, and what the runs placed before this one still
 * plan. One placed after is left out, or the two would each give way to the other.
 */
async function entriesFor(
	ctx: Ctx,
	run: Run,
	module: EngineModule,
	subjects: string[],
	earlier: string[],
	today: PlainDate,
	registry: ModuleRegistry
): Promise<Entry[]> {
	if (!subjects.length) return [];
	const from = `${run.season - 1}-01-01`;
	const to = `${run.season + 1}-12-31`;
	const outside = (await module.outside?.(ctx, subjects, from, to)) ?? [];

	const rows = await ctx.db
		.select({
			line: occurrenceLine,
			expectedOn: occurrence.expectedOn,
			programId: program.id,
			module: program.module
		})
		.from(occurrenceLine)
		.innerJoin(occurrence, eq(occurrence.id, occurrenceLine.occurrenceId))
		.innerJoin(programRun, eq(programRun.id, occurrence.runId))
		.innerJoin(program, eq(program.id, programRun.programId))
		.where(
			and(
				ne(occurrence.runId, run.id),
				inArray(occurrenceLine.subject, subjects),
				or(
					and(
						eq(occurrenceLine.state, 'done'),
						isNotNull(occurrenceLine.doneOn),
						between(occurrenceLine.doneOn, from, to)
					),
					and(
						eq(occurrenceLine.state, 'todo'),
						eq(occurrenceLine.leftOut, false),
						eq(occurrence.state, 'open'),
						inArray(occurrence.runId, earlier)
					)
				)
			)
		)
		.orderBy(asc(occurrence.expectedOn), asc(occurrenceLine.position), asc(occurrenceLine.id));

	const entries: Entry[] = [];
	for (const { line, expectedOn, programId, module: moduleId } of rows) {
		const planned = line.state === 'todo';
		// Like the run's own, a line whose day has passed would go down today.
		const on = planned ? (expectedOn > today ? expectedOn : today) : line.doneOn!;
		if (on < from || on > to) continue;
		const owner = findModule(registry, moduleId);
		const facts =
			(planned ? null : line.facts) ??
			(owner ? await factsOf(ctx, owner, line.payload, programId) : null);
		if (!facts) continue;
		entries.push({
			on,
			subject: line.subject,
			tags: facts.tags,
			contributions: facts.contributions
				.filter((c) => c.subject === line.subject)
				.map(({ measure, amount }) => ({ measure, amount })),
			...(planned && { planned })
		});
	}
	return [...outside, ...entries];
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
