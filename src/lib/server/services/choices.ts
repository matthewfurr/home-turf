/** What the household decides about a finding, and what something outside a program would meet. */
import { randomUUID } from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { checkEntry } from '../../engine/checks';
import type { Entry, Finding, Rule } from '../../engine/types';
import { choiceInput } from '../../schemas/choices';
import { plainDate } from '../../schemas/dates';
import { isStorableText, text } from '../../schemas/text';
import { AppError, type Ctx } from '../context';
import { findingChoice, program, programItem, programStep } from '../db/schema';
import { findModule, modules, type ModuleRegistry } from '../engine/modules';
import { checkInput } from '../forms';
import { doneEntries } from './run-entries';
import { holdRuns, layOutProgram } from './runs';

type ChoiceKey = z.infer<typeof choiceInput>;

// Without the item: an id the database cannot hold names no item, rather than being a bad field.
const choiceKey = choiceInput.omit({ itemId: true });

const outsideEntry = z.object({
	on: plainDate,
	subject: text(),
	tags: z.array(text()),
	contributions: z.array(z.object({ measure: text(), amount: z.number() }))
});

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
 * that is not archived, against what has already gone down. It writes nothing.
 */
export async function askAbout(
	ctx: Ctx,
	moduleId: string,
	entry: Entry,
	registry: ModuleRegistry = modules
): Promise<Finding[]> {
	const module = findModule(registry, moduleId);
	if (!module) throw new AppError('not_found', 'There is no such module.');
	const asked = checkInput(outsideEntry, entry);
	const season = Number(asked.on.slice(0, 4));

	const programs = await ctx.db
		.select({ programId: program.id })
		.from(program)
		.where(and(eq(program.module, moduleId), isNull(program.archivedAt)))
		.orderBy(asc(program.createdAt), asc(program.id));

	const rules: Rule[] = [];
	// Two programs can give the same rule, and the older one's is used. One program's own rules are
	// all applied, as the layout applies them.
	const taken = new Set<string>();
	for (const { programId } of programs) {
		const own = (await module.rules(ctx, { programId, season })).filter(
			(rule) => rule.kind !== 'together' && rule.subject === asked.subject && !taken.has(rule.key)
		);
		for (const rule of own) taken.add(rule.key);
		rules.push(...own);
	}

	const entries = await doneEntries(ctx, module, asked.subject, season, registry);
	return checkEntry({ entry: asked, entries, rules });
}
