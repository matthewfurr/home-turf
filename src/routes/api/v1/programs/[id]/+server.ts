import { endpoint, ok } from '#lib/server/api/respond.ts';
import { getProgram } from '#lib/server/services/programs.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx, { params }) =>
	ok(await getProgram(ctx, params.id))
);
