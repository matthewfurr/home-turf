import { taskWindow } from '#lib/schemas/tasks.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { rescheduleTask } from '#lib/server/services/tasks.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = endpoint(async (ctx, { params, request }) =>
	ok(await rescheduleTask(ctx, params.id, await readBody(request, taskWindow)))
);
