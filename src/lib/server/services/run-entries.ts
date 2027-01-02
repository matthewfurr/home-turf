/** What counts toward a run's rules from outside it. */
import { and, asc, between, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import type { PlainDate } from '../../dates';
import type { Entry } from '../../engine/types';
import type { Ctx } from '../context';
import {
	occurrence,
	occurrenceLine,
	program,
	programItem,
	programRun,
	programStep
} from '../db/schema';
import { factsOf, findModule, type EngineModule, type ModuleRegistry } from '../engine/modules';
import type { Run } from './run-order';

/**
 * What else counts on the subjects, from the year before the run's to the year after: what was done
 * outside any program, what any other run has done, and what the runs placed before this one still
 * plan. One placed after is left out, or the two would each give way to the other.
 */
export async function entriesFor(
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
		.innerJoin(programItem, eq(programItem.id, occurrenceLine.itemId))
		.innerJoin(programStep, eq(programStep.id, programItem.stepId))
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
						isNull(programItem.removedAt),
						isNull(programStep.removedAt),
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
			(owner ? await factsOf(ctx, owner, line.payload, programId, line.details) : null);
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
