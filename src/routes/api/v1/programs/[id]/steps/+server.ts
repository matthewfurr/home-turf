import { stepInput } from '#lib/schemas/programs.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { addStep } from '#lib/server/services/programs.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = endpoint(async (ctx, { params, request }) =>
	ok(await addStep(ctx, params.id, await readBody(request, stepInput)), 201)
);
