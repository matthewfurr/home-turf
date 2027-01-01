import { randomUUID } from 'node:crypto';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import type { PlainDate } from '../../dates';
import { logFilter } from '../../schemas/tasks';
import type { Actor, Ctx } from '../context';
import { logEntry } from '../db/schema';
import { checkInput } from '../forms';

export type LogEntry = {
	id: string;
	/** Null once the task has been deleted. */
	taskId: string | null;
	/** The task's title when this was written. */
	taskTitle: string;
	action: 'done' | 'skipped' | 'reopened';
	actorType: Actor['type'];
	actorId: string | null;
	actorName: string;
	occurredOn: PlainDate;
	details: Record<string, unknown>;
	createdAt: Date;
};

/** The row without its sequence, which only settles the order of entries written together. */
function toEntry(row: typeof logEntry.$inferSelect): LogEntry {
	const { id, taskId, taskTitle, action, actorType, actorId } = row;
	const { actorName, occurredOn, details, createdAt } = row;
	return {
		id,
		taskId,
		taskTitle,
		action,
		actorType,
		actorId,
		actorName,
		occurredOn,
		details,
		createdAt
	};
}

/**
 * Writes down what the actor did to a task. The actor is copied, not referred to, so the entry still
 * reads after a member or an API key is gone.
 */
export async function addLogEntry(
	ctx: Ctx,
	entry: Pick<LogEntry, 'taskId' | 'taskTitle' | 'action' | 'occurredOn'> & {
		details?: LogEntry['details'];
	}
): Promise<void> {
	const { actor } = ctx;
	await ctx.db.insert(logEntry).values({
		id: randomUUID(),
		...entry,
		actorType: actor.type,
		actorId: actor.type === 'system' ? null : actor.id,
		actorName: actor.type === 'system' ? 'Home Turf' : actor.name,
		createdAt: ctx.now
	});
}

/** In the order written. `from` and `to` go by the day it happened, both counted. */
export async function listLog(
	ctx: Ctx,
	f: { from?: PlainDate; to?: PlainDate; taskId?: string; limit?: number; offset?: number } = {}
): Promise<LogEntry[]> {
	const { from, to, taskId, limit, offset } = checkInput(logFilter, f);
	const rows = await ctx.db
		.select()
		.from(logEntry)
		.where(
			and(
				from === undefined ? undefined : gte(logEntry.occurredOn, from),
				to === undefined ? undefined : lte(logEntry.occurredOn, to),
				taskId === undefined ? undefined : eq(logEntry.taskId, taskId)
			)
		)
		.orderBy(asc(logEntry.createdAt), asc(logEntry.sequence))
		.limit(limit ?? Number.MAX_SAFE_INTEGER)
		.offset(offset ?? 0);
	return rows.map(toEntry);
}
