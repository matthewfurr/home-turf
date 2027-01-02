/** Which runs there are, and which of them comes first where they compete. */
import { and, asc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Ctx } from '../context';
import { occurrence, program, programRun } from '../db/schema';
import { yardToday } from './yard-read';

/** A run, with what its program says of it. */
export type Run = {
	id: string;
	programId: string;
	season: number;
	module: string;
	archived: boolean;
};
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
