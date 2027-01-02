/** What the household decides about a finding, and what something outside a program would meet. */
import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { checkEntry } from '../../engine/checks';
import type { Entry, Finding, Rule } from '../../engine/types';
import { isStorableText, text } from '../../schemas/text';
import { AppError, type Ctx } from '../context';
import {
	findingChoice,
	occurrence,
	occurrenceLine,
	program,
	programItem,
	programRun,
	programStep
} from '../db/schema';
import { findModule, modules, type ModuleRegistry } from '../engine/modules';
import { checkInput } from '../forms';
import { doneEntries } from './run-entries';
import { placingOrder } from './run-order';
import { holdRuns, layOutProgram } from './runs';

/** The finding a choice is about: an item of a program, a rule and a subject. */
type ChoiceKey = { itemId: string; ruleKey: string; subject: string };

const choiceKey = z.object({ ruleKey: text(), subject: text() });

/**
 * Keeps an item on a subject despite a rule, from now on and in every year. It may be decided before
 * the rule has found anything. Keeping it again changes nothing, and still says who kept it first.
 */
export async function keep(
	ctx: Ctx,
	programId: string,
	choice: ChoiceKey,
	registry: ModuleRegistry = modules
): Promise<void> {
	await deciding(ctx, programId, choice, registry, async (inTx, key) => {
		const { actor } = inTx;
		await inTx.db
			.insert(findingChoice)
			.values({
				id: randomUUID(),
				...key,
				actorType: actor.type,
				actorId: actor.type === 'system' ? null : actor.id,
				actorName: actor.type === 'system' ? 'Home Turf' : actor.name,
				decidedAt: inTx.now
			})
			.onConflictDoNothing();
	});
}

/** Undoes `keep`, so that the finding has its effect again. */
export async function takeBack(
	ctx: Ctx,
	programId: string,
	choice: ChoiceKey,
	registry: ModuleRegistry = modules
): Promise<void> {
	await deciding(ctx, programId, choice, registry, async (inTx, { itemId, ruleKey, subject }) => {
		await inTx.db
			.delete(findingChoice)
			.where(
				and(
					eq(findingChoice.itemId, itemId),
					eq(findingChoice.ruleKey, ruleKey),
					eq(findingChoice.subject, subject)
				)
			);
	});
}

/** Records or removes a choice, and lays the program's runs out again in the same transaction. */
async function deciding(
	ctx: Ctx,
	programId: string,
	{ itemId, ...rest }: ChoiceKey,
	registry: ModuleRegistry,
	write: (inTx: Ctx, key: ChoiceKey) => Promise<void>
): Promise<void> {
	const key = { itemId, ...checkInput(choiceKey, rest) };
	await ctx.db.transaction(async (tx) => {
		const inTx = { ...ctx, db: tx };
		// The layout ends in the tasks, so every run is held before anything else is.
		await holdRuns(inTx);
		await requireItem(inTx, programId, itemId);
		await write(inTx, key);
		await layOutProgram(inTx, programId, {}, registry);
	});
}

/** An item that is in the program: neither it nor its step has been removed. */
async function requireItem(ctx: Ctx, programId: string, itemId: string): Promise<void> {
	const missing = new AppError('not_found', 'There is no such item in this program.');
	if (!isStorableText(programId) || !isStorableText(itemId)) throw missing;
	const [row] = await ctx.db
		.select({ id: programItem.id })
		.from(programItem)
		.innerJoin(programStep, eq(programStep.id, programItem.stepId))
		.where(
			and(
				eq(programItem.id, itemId),
				eq(programStep.programId, programId),
				isNull(programItem.removedAt),
				isNull(programStep.removedAt)
			)
		);
	if (!row) throw missing;
}

/**
 * What something done outside any program would meet, by the rules of every program of the module
 * that has the subject that year, against what has already gone down. It writes nothing.
 */
export async function askAbout(
	ctx: Ctx,
	moduleId: string,
	entry: Entry,
	registry: ModuleRegistry = modules
): Promise<Finding[]> {
	const module = findModule(registry, moduleId);
	if (!module) throw new AppError('not_found', 'There is no such module.');
	// Nothing can be stored under such a subject, so no program has it.
	if (!isStorableText(entry.subject)) return [];
	const season = Number(entry.on.slice(0, 4));

	const covering = await ctx.db
		.selectDistinct({
			programId: program.id,
			createdAt: program.createdAt,
			season: programRun.season
		})
		.from(programRun)
		.innerJoin(program, eq(program.id, programRun.programId))
		.innerJoin(occurrence, eq(occurrence.runId, programRun.id))
		.innerJoin(occurrenceLine, eq(occurrenceLine.occurrenceId, occurrence.id))
		.where(
			and(
				eq(program.module, moduleId),
				eq(programRun.season, season),
				eq(occurrenceLine.subject, entry.subject)
			)
		)
		.orderBy(...placingOrder);
	if (!covering.length) return [];

	// Two programs can give the same rule. The older one's is used.
	const rules = new Map<string, Rule>();
	for (const { programId } of covering) {
		for (const rule of await module.rules(ctx, { programId, season })) {
			if (rule.kind === 'together' || rule.subject !== entry.subject) continue;
			if (!rules.has(rule.key)) rules.set(rule.key, rule);
		}
	}

	const entries = await doneEntries(ctx, module, entry.subject, season, registry);
	return checkEntry({ entry, entries, rules: [...rules.values()] });
}
