import { taskListQuery, taskRequest } from '#lib/schemas/tasks.ts';
import { endpoint, ok, readBody, readQuery } from '#lib/server/api/respond.ts';
import { createTask, listTasks, type TaskInput } from '#lib/server/services/tasks.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx, { url }) =>
	ok(await listTasks(ctx, readQuery(url, taskListQuery)))
);

export const POST: RequestHandler = endpoint(async (ctx, { request }) => {
	// The schema has made sure of the dates or the anchor, which its type cannot say.
	const input = (await readBody(request, taskRequest)) as TaskInput;
	return ok(await createTask(ctx, input), 201);
});
