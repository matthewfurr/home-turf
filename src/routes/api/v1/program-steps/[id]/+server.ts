import { stepPatch } from '#lib/schemas/programs.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { deleteStep, updateStep } from '#lib/server/services/programs.ts';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = endpoint(async (ctx, { params, request }) =>
	ok(await updateStep(ctx, params.id, await readBody(request, stepPatch)))
);

export const DELETE: RequestHandler = endpoint(async (ctx, { params }) =>
	ok(await deleteStep(ctx, params.id))
);
