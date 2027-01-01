import { completion } from '#lib/schemas/tasks.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { completeTask } from '#lib/server/services/tasks.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = endpoint(async (ctx, { params, request }) => {
	const options = await readBody(request, completion, { optional: true });
	return ok(await completeTask(ctx, params.id, options));
});
