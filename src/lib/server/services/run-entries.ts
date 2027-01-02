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
export function entriesFor(
	ctx: Ctx,
	run: Run,
	module: EngineModule,
	subjects: string[],
	earlier: string[],
	today: PlainDate,
	registry: ModuleRegistry
): Promise<Entry[]> {
	const which = { except: run.id, planned: { earlier, today } };
	return gather(ctx, module, subjects, run.season, which, registry);
}

/**
 * What has already gone down on a subject, from the year before to the year after: what was done
 * outside any program, and what any run of the module's programs has done. Nothing that is only
 * planned, since what really happens has first call and the plans are then laid around it.
 */
export function doneEntries(
	ctx: Ctx,
	module: EngineModule,
	subject: string,
	year: number,
	registry: ModuleRegistry
): Promise<Entry[]> {
	return gather(ctx, module, [subject], year, { programsOf: module.id }, registry);
}

/** Which lines are gathered. Done ones always are; ones still to do only where `planned` says. */
type Which = {
	/** The run whose own lines are not wanted. */
	except?: string;
	/** Only the lines of this module's programs. */
	programsOf?: string;
	/** The lines still to do in the runs named, dated no earlier than today. */
	planned?: { earlier: string[]; today: PlainDate };
};

async function gather(
	ctx: Ctx,
	module: EngineModule,
	subjects: string[],
	year: number,
	{ except, programsOf, planned: plans }: Which,
	registry: ModuleRegistry
): Promise<Entry[]> {
	if (!subjects.length) return [];
	const from = `${year - 1}-01-01`;
	const to = `${year + 1}-12-31`;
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
				except === undefined ? undefined : ne(occurrence.runId, except),
				programsOf === undefined ? undefined : eq(program.module, programsOf),
				inArray(occurrenceLine.subject, subjects),
				or(
					and(
						eq(occurrenceLine.state, 'done'),
						isNotNull(occurrenceLine.doneOn),
						between(occurrenceLine.doneOn, from, to)
					),
					plans &&
						and(
							eq(occurrenceLine.state, 'todo'),
							eq(occurrenceLine.leftOut, false),
							eq(occurrence.state, 'open'),
							isNull(programItem.removedAt),
							isNull(programStep.removedAt),
							inArray(occurrence.runId, plans.earlier)
						)
				)
			)
		)
		.orderBy(asc(occurrence.expectedOn), asc(occurrenceLine.position), asc(occurrenceLine.id));

	const entries: Entry[] = [];
	for (const { line, expectedOn, programId, module: moduleId } of rows) {
		const planned = line.state === 'todo';
		// Like the run's own, a line whose day has passed would go down today.
		const on = planned ? (expectedOn > plans!.today ? expectedOn : plans!.today) : line.doneOn!;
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
