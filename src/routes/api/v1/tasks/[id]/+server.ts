import { taskPatch } from '#lib/schemas/tasks.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { deleteTask, getTask, updateTask } from '#lib/server/services/tasks.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx, { params }) =>
	ok(await getTask(ctx, params.id))
);

export const PATCH: RequestHandler = endpoint(async (ctx, { params, request }) =>
	ok(await updateTask(ctx, params.id, await readBody(request, taskPatch)))
);

export const DELETE: RequestHandler = endpoint(async (ctx, { params }) =>
	ok(await deleteTask(ctx, params.id))
);
