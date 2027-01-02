import { choiceInput } from '#lib/schemas/choices.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { takeBack } from '#lib/server/services/choices.ts';
import { readCurrentRun } from '#lib/server/services/runs.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = endpoint(async (ctx, { params, request }) => {
	await takeBack(ctx, params.id, await readBody(request, choiceInput));
	return ok(await readCurrentRun(ctx, params.id));
});
