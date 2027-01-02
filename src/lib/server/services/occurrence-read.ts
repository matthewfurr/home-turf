/** What a task says of the step it stands for. */
import { eq, inArray, sql } from 'drizzle-orm';
import { isStorableText } from '../../schemas/text';
import { AppError, type Ctx } from '../context';
import { occurrence, occurrenceLine, program, programRun } from '../db/schema';
import { findModule, modules, type ModuleRegistry } from '../engine/modules';

export type TaskOccurrence = {
	id: string;
	programId: string;
	season: number;
	stepId: string;
	/** Lines that are left out are in neither count. */
	linesDone: number;
	linesTotal: number;
	/** The module's page for it. */
	href: string;
};

/** The step a task stands for, or null if it is not a step's. */
export async function occurrenceOfTask(
	ctx: Ctx,
	taskId: string
): Promise<{ id: string; runId: string; programId: string; season: number } | null> {
	const [row] = await ctx.db
		.select({
			id: occurrence.id,
			runId: occurrence.runId,
			programId: programRun.programId,
			season: programRun.season
		})
		.from(occurrence)
		.innerJoin(programRun, eq(programRun.id, occurrence.runId))
		.where(eq(occurrence.taskId, taskId));
	return row ?? null;
}

/** The run that a line, or an occurrence, is in. */
export async function runOfTarget(
	ctx: Ctx,
	target: { lineId: string } | { occurrenceId: string }
): Promise<{ programId: string; season: number }> {
	const missing = new AppError('not_found', 'There is no such line.');
	const id = 'lineId' in target ? target.lineId : target.occurrenceId;
	if (!isStorableText(id)) throw missing;
	const runs = ctx.db
		.select({ programId: programRun.programId, season: programRun.season })
		.from(occurrence)
		.innerJoin(programRun, eq(programRun.id, occurrence.runId));
	const [row] = await ('lineId' in target
		? runs
				.innerJoin(occurrenceLine, eq(occurrenceLine.occurrenceId, occurrence.id))
				.where(eq(occurrenceLine.id, id))
		: runs.where(eq(occurrence.id, id)));
	if (!row) throw missing;
	return row;
}

/**
 * The tasks, each with the step it stands for. One query, however many there are. A module that is
 * gone has no page to lead to, so its steps' tasks read as ordinary ones.
 */
export async function attachOccurrences<T extends { id: string }>(
	ctx: Ctx,
	tasks: T[],
	registry: ModuleRegistry = modules
): Promise<(T & { occurrence: TaskOccurrence | null })[]> {
	if (!tasks.length) return [];
	const counted = sql`${occurrenceLine.id} is not null and not ${occurrenceLine.leftOut}`;
	const rows = await ctx.db
		.select({
			taskId: occurrence.taskId,
			module: program.module,
			id: occurrence.id,
			programId: programRun.programId,
			season: programRun.season,
			stepId: occurrence.stepId,
			linesDone:
				sql<number>`count(*) filter (where ${counted} and ${occurrenceLine.state} = 'done')`.mapWith(
					Number
				),
			linesTotal: sql<number>`count(*) filter (where ${counted})`.mapWith(Number)
		})
		.from(occurrence)
		.innerJoin(programRun, eq(programRun.id, occurrence.runId))
		.innerJoin(program, eq(program.id, programRun.programId))
		.leftJoin(occurrenceLine, eq(occurrenceLine.occurrenceId, occurrence.id))
		.where(
			inArray(
				occurrence.taskId,
				tasks.map((task) => task.id)
			)
		)
		.groupBy(occurrence.id, programRun.id, program.id);

	const byTask = new Map(
		rows.flatMap(({ taskId, module, ...found }) => {
			const from = findModule(registry, module);
			if (!from) return [];
			const { id: occurrenceId, programId, season } = found;
			const href = from.occurrenceHref({ programId, season, occurrenceId });
			return [[taskId, { ...found, href }] as const];
		})
	);
	return tasks.map((task) => ({ ...task, occurrence: byTask.get(task.id) ?? null }));
}
