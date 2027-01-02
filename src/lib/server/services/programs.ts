/** What a module keeps to be done over a season: programs, their steps, and the items in those. */
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { seriesOf } from '../../engine/triggers';
import type { Trigger } from '../../engine/types';
import {
	itemInput,
	itemPatch,
	programInput,
	programListQuery,
	stepInput,
	stepPatch
} from '../../schemas/programs';
import { isStorableText } from '../../schemas/text';
import { AppError, type Ctx } from '../context';
import { program, programItem, programStep } from '../db/schema';
import { measures, type MeasureRegistry } from '../engine/measures';
import { findModule, modules, type EngineModule, type ModuleRegistry } from '../engine/modules';
import { checkInput } from '../forms';
import { checkSubject } from './areas';
import { holdYearlyEvents } from './events';
import { ensureMilestone } from './milestones';
import { titleOf } from './run-inputs';
import { ensureRuns, layOutProgram } from './runs';
import { yardToday } from './yard-read';

export type Item = { id: string; stepId: string; position: number; payload: unknown };
export type Step = {
	id: string;
	programId: string;
	position: number;
	title: string;
	trigger: Trigger;
	notes: string;
	items: Item[];
};
export type Program = {
	id: string;
	module: string;
	name: string;
	subjectType: 'yard' | 'area';
	subjectId: string | null;
	steps: Step[];
};

function programNotFound(): AppError {
	return new AppError('not_found', 'There is no such program.');
}

function stepNotFound(): AppError {
	return new AppError('not_found', 'There is no such step.');
}

function itemNotFound(): AppError {
	return new AppError('not_found', 'There is no such item.');
}

function moduleFor(registry: ModuleRegistry, id: string): EngineModule {
	const found = findModule(registry, id);
	if (!found) throw new AppError('not_found', 'There is no such module.');
	return found;
}

/** A step as callers see it. */
function named(step: Step): Step {
	return { ...step, title: titleOf(step) };
}

/** The rows with their steps and items, in order and as stored. Removed ones are left out. */
async function withSteps(ctx: Ctx, rows: (typeof program.$inferSelect)[]): Promise<Program[]> {
	const programIds = rows.map((row) => row.id);
	const steps = await ctx.db
		.select()
		.from(programStep)
		.where(and(inArray(programStep.programId, programIds), isNull(programStep.removedAt)))
		.orderBy(asc(programStep.position));
	const stepIds = steps.map((step) => step.id);
	const items = await ctx.db
		.select()
		.from(programItem)
		.where(and(inArray(programItem.stepId, stepIds), isNull(programItem.removedAt)))
		.orderBy(asc(programItem.position));

	return rows.map(({ id, module, name, subjectType, subjectId }) => ({
		id,
		module,
		name,
		subjectType,
		subjectId,
		steps: steps
			.filter((step) => step.programId === id)
			.map(({ id, programId, position, title, trigger, notes }) => ({
				id,
				programId,
				position,
				title,
				trigger,
				notes,
				items: items
					.filter((item) => item.stepId === id)
					.map(({ id, stepId, position, payload }) => ({ id, stepId, position, payload }))
			}))
	}));
}

/** A program with its titles as stored, which is what a change works from. */
async function storedProgram(ctx: Ctx, id: string): Promise<Program> {
	if (!isStorableText(id)) throw programNotFound();
	const rows = await ctx.db.select().from(program).where(eq(program.id, id));
	if (!rows.length) throw programNotFound();
	const [found] = await withSteps(ctx, rows);
	return found;
}

function withTitles(found: Program): Program {
	return { ...found, steps: found.steps.map(named) };
}

export async function getProgram(ctx: Ctx, id: string): Promise<Program> {
	return withTitles(await storedProgram(ctx, id));
}

/** By name. Archived programs are left out. */
export async function listPrograms(ctx: Ctx, f: { module?: string } = {}): Promise<Program[]> {
	const { module } = checkInput(programListQuery, f);
	const rows = await ctx.db
		.select()
		.from(program)
		.where(
			and(isNull(program.archivedAt), module === undefined ? undefined : eq(program.module, module))
		)
		.orderBy(asc(program.name), asc(program.id));
	return (await withSteps(ctx, rows)).map(withTitles);
}

/**
 * Makes what a year's runs need: the milestones their steps wait for, then the runs themselves. A
 * milestone that cannot be made is logged and left, and its step has no day until it can.
 */
export async function ensureSeason(
	ctx: Ctx,
	year: number,
	registry: MeasureRegistry = measures
): Promise<void> {
	const steps = await ctx.db
		.select({ trigger: programStep.trigger })
		.from(programStep)
		.innerJoin(program, eq(program.id, programStep.programId))
		.where(and(isNull(program.archivedAt), isNull(programStep.removedAt)))
		.orderBy(
			asc(program.createdAt),
			asc(program.id),
			asc(programStep.position),
			asc(programStep.id)
		);
	for (const { trigger } of steps) {
		if (trigger.kind !== 'milestone') continue;
		const { measure, direction, value, fallback } = trigger;
		try {
			await ensureMilestone(ctx, { measure, direction, value }, year, fallback, registry);
		} catch (error) {
			if (!(error instanceof AppError)) throw error;
			console.error(`The ${year} milestone ${seriesOf(trigger)} was not made:`, error.message);
		}
	}
	await ensureRuns(ctx, year);
}

/**
 * What the dates of a program's steps are worked out from: which steps there are, in what order,
 * what sets each one off, and whether an item that one counts from is still there.
 */
function datesRestOn({ steps }: Program): string {
	const items = new Set(steps.flatMap((step) => step.items.map((item) => item.id)));
	return JSON.stringify(
		steps.map(({ id, trigger }) => [
			id,
			trigger,
			trigger.kind === 'after' && trigger.itemId !== undefined && items.has(trigger.itemId)
		])
	);
}

/**
 * Brings a program's runs in line with what it now says. An archived one's stay as they are.
 * `before` is the program as it was stored before the change, and null for a new one. How far a step
 * has moved is counted afresh only when the change touches what dates are worked out from, so that
 * new notes or a new rate do not wipe it.
 */
export async function afterProgramChanged(
	ctx: Ctx,
	programId: string,
	before: Program | null,
	registry: ModuleRegistry = modules,
	measureRegistry: MeasureRegistry = measures
): Promise<void> {
	const [row] = await ctx.db
		.select({ archivedAt: program.archivedAt })
		.from(program)
		.where(eq(program.id, programId));
	if (!row || row.archivedAt) return;
	await holdYearlyEvents(ctx);
	const year = Number((await yardToday(ctx)).slice(0, 4));
	await ensureSeason(ctx, year, measureRegistry);
	await ensureSeason(ctx, year + 1, measureRegistry);
	const rebase =
		!before || datesRestOn(before) !== datesRestOn(await storedProgram(ctx, programId));
	await layOutProgram(ctx, programId, { rebase }, registry, measureRegistry);
}

export async function createProgram(
	ctx: Ctx,
	input: { module: string; name: string; subjectType?: 'yard' | 'area'; subjectId?: string | null },
	registry: ModuleRegistry = modules
): Promise<Program> {
	const parsed = checkInput(programInput, input);
	const { module, name, subjectType = 'yard', subjectId = null } = parsed;
	moduleFor(registry, module);

	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		await checkSubject(inTx, subjectType, subjectId);
		const id = randomUUID();
		await tx
			.insert(program)
			.values({ id, module, name, subjectType, subjectId, createdAt: ctx.now });
		await afterProgramChanged(inTx, id, null, registry);
		return getProgram(inTx, id);
	});
}

/**
 * Runs a change to a program in a transaction that holds the program, so that two changes at once
 * cannot number the same places or count from what the other is removing.
 */
function changing<T>(
	ctx: Ctx,
	programId: string,
	registry: ModuleRegistry,
	change: (inTx: Ctx, current: Program) => Promise<T>
): Promise<T> {
	return ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		// Not the strongest lock, which would also hold up another change giving this program a run.
		await tx
			.select({ id: program.id })
			.from(program)
			.where(eq(program.id, programId))
			.for('no key update');
		const current = await storedProgram(inTx, programId);
		const result = await change(inTx, current);
		await afterProgramChanged(inTx, programId, current, registry);
		return result;
	});
}

/** A change to a step that is in its program. */
async function changingStep<T>(
	ctx: Ctx,
	stepId: string,
	registry: ModuleRegistry,
	change: (inTx: Ctx, current: Program, step: Step) => Promise<T>
): Promise<T> {
	if (!isStorableText(stepId)) throw stepNotFound();
	const [row] = await ctx.db
		.select({ programId: programStep.programId })
		.from(programStep)
		.where(eq(programStep.id, stepId));
	if (!row) throw stepNotFound();

	return changing(ctx, row.programId, registry, (inTx, current) => {
		// Looked for again now that the program is held: it may just have been removed.
		const step = current.steps.find((s) => s.id === stepId);
		if (!step) throw stepNotFound();
		return change(inTx, current, step);
	});
}

/** A change to an item that is in its program. */
async function changingItem<T>(
	ctx: Ctx,
	itemId: string,
	registry: ModuleRegistry,
	change: (inTx: Ctx, current: Program, step: Step, item: Item) => Promise<T>
): Promise<T> {
	if (!isStorableText(itemId)) throw itemNotFound();
	const [row] = await ctx.db
		.select({ programId: programStep.programId })
		.from(programItem)
		.innerJoin(programStep, eq(programStep.id, programItem.stepId))
		.where(eq(programItem.id, itemId));
	if (!row) throw itemNotFound();

	return changing(ctx, row.programId, registry, (inTx, current) => {
		for (const step of current.steps) {
			const item = step.items.find((i) => i.id === itemId);
			if (item) return change(inTx, current, step, item);
		}
		throw itemNotFound();
	});
}

/** The order with `entry` at `position`, counted from 1. With no position, or past the end, last. */
function placed<T extends { id: string }>(order: T[], entry: T, position = order.length + 1): T[] {
	const rest = order.filter((other) => other.id !== entry.id);
	return rest.toSpliced(position - 1, 0, entry);
}

/** Numbers the rows from 1 in the order given, writing those whose number changes. */
async function renumber(
	ctx: Ctx,
	table: typeof programStep | typeof programItem,
	order: { id: string; position: number }[]
): Promise<void> {
	for (const [index, { id, position }] of order.entries()) {
		if (position === index + 1) continue;
		await ctx.db
			.update(table)
			.set({ position: index + 1 })
			.where(eq(table.id, id));
	}
}

type Counting = { id: string; position: number; title: string; trigger: Trigger };

function countedFrom(step: Counting): AppError {
	return new AppError('conflict', `“${titleOf(step)}” counts from this one. Change that first.`);
}

/**
 * Refuses an order of steps in which the changed one counts from something that is not earlier, or
 * in which another no longer comes after the changed one that it counts from.
 */
function checkOrder(order: (Counting & { items: Item[] })[], changedId: string): void {
	for (const [index, step] of order.entries()) {
		const { id, trigger } = step;
		if (trigger.kind !== 'after') continue;
		const from = order.slice(0, index).find((other) => other.id === trigger.stepId);
		if (id === changedId) {
			const field = !from
				? 'trigger.stepId'
				: trigger.itemId !== undefined && !from.items.some((i) => i.id === trigger.itemId)
					? 'trigger.itemId'
					: null;
			if (field) {
				const message = 'Choose an earlier step.';
				throw new AppError('invalid', message, { [field]: message });
			}
		} else if (!from && trigger.stepId === changedId) {
			// Its position is still the one from before the change.
			throw countedFrom(step);
		}
	}
}

export async function addStep(
	ctx: Ctx,
	programId: string,
	input: { title?: string; trigger: Trigger; notes?: string; position?: number },
	registry: ModuleRegistry = modules
): Promise<Step> {
	const { title = '', trigger, notes = '', position } = checkInput(stepInput, input);
	if (!isStorableText(programId)) throw programNotFound();

	return changing(ctx, programId, registry, async (inTx, current) => {
		moduleFor(registry, current.module);
		const id = randomUUID();
		const added = { id, programId, trigger, notes, title, position: 0, items: [] };
		const order = placed<Step>(current.steps, added, position);
		added.position = order.indexOf(added) + 1;
		checkOrder(order, id);

		const { items, ...values } = added;
		await inTx.db.insert(programStep).values(values);
		await renumber(inTx, programStep, order);
		return named({ ...values, items });
	});
}

export async function updateStep(
	ctx: Ctx,
	stepId: string,
	patch: Partial<{ title: string; trigger: Trigger; notes: string; position: number }>,
	registry: ModuleRegistry = modules
): Promise<Step> {
	const { position, title, trigger, notes } = checkInput(stepPatch, patch);

	return changingStep(ctx, stepId, registry, async (inTx, current, step) => {
		moduleFor(registry, current.module);
		const changed = {
			...step,
			title: title ?? step.title,
			trigger: trigger ?? step.trigger,
			notes: notes ?? step.notes
		};
		// A step that stays where it is keeps its place in the order.
		const order = placed(current.steps, changed, position ?? step.position);
		changed.position = order.indexOf(changed) + 1;
		checkOrder(order, stepId);

		await inTx.db
			.update(programStep)
			.set({
				title: changed.title,
				trigger: changed.trigger,
				notes: changed.notes,
				position: changed.position
			})
			.where(eq(programStep.id, stepId));
		await renumber(inTx, programStep, order);
		return named(changed);
	});
}

export async function deleteStep(
	ctx: Ctx,
	stepId: string,
	registry: ModuleRegistry = modules
): Promise<void> {
	await changingStep(ctx, stepId, registry, async (inTx, current) => {
		const counting = current.steps.find(
			(s) => s.trigger.kind === 'after' && s.trigger.stepId === stepId
		);
		if (counting) throw countedFrom(counting);
		await inTx.db.update(programStep).set({ removedAt: ctx.now }).where(eq(programStep.id, stepId));
		await renumber(
			inTx,
			programStep,
			current.steps.filter((s) => s.id !== stepId)
		);
	});
}

export async function addItem(
	ctx: Ctx,
	stepId: string,
	input: { payload: unknown; position?: number },
	registry: ModuleRegistry = modules
): Promise<Item> {
	const { payload, position } = checkInput(itemInput, input);

	return changingStep(ctx, stepId, registry, async (inTx, current, step) => {
		const added = {
			id: randomUUID(),
			stepId,
			position: 0,
			payload: checkInput(moduleFor(registry, current.module).payload, payload)
		};
		const order = placed<Item>(step.items, added, position);
		added.position = order.indexOf(added) + 1;
		await inTx.db.insert(programItem).values(added);
		await renumber(inTx, programItem, order);
		return added;
	});
}

export async function updateItem(
	ctx: Ctx,
	itemId: string,
	patch: { payload?: unknown; position?: number },
	registry: ModuleRegistry = modules
): Promise<Item> {
	const { payload, position } = checkInput(itemPatch, patch);

	return changingItem(ctx, itemId, registry, async (inTx, current, step, item) => {
		const module = moduleFor(registry, current.module);
		const changed = {
			...item,
			payload: payload === undefined ? item.payload : checkInput(module.payload, payload)
		};
		const order = placed(step.items, changed, position ?? item.position);
		changed.position = order.indexOf(changed) + 1;
		await inTx.db
			.update(programItem)
			.set({ payload: changed.payload, position: changed.position })
			.where(eq(programItem.id, itemId));
		await renumber(inTx, programItem, order);
		return changed;
	});
}

export async function deleteItem(
	ctx: Ctx,
	itemId: string,
	registry: ModuleRegistry = modules
): Promise<void> {
	await changingItem(ctx, itemId, registry, async (inTx, current, step) => {
		const counting = current.steps.find(
			(s) => s.trigger.kind === 'after' && s.trigger.itemId === itemId
		);
		if (counting) throw countedFrom(counting);
		await inTx.db.update(programItem).set({ removedAt: ctx.now }).where(eq(programItem.id, itemId));
		await renumber(
			inTx,
			programItem,
			step.items.filter((i) => i.id !== itemId)
		);
	});
}
