import { z } from 'zod';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { reopenTask } from '#lib/server/services/tasks.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = endpoint(async (ctx, { params, request }) => {
	// It takes nothing, but a body that is not a JSON object is still a mistake worth telling.
	await readBody(request, z.object({}), { optional: true });
	return ok(await reopenTask(ctx, params.id));
});
