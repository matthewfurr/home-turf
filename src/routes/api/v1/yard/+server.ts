import { yardInput } from '#lib/schemas/yard.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { getYard, saveYard } from '#lib/server/services/yard.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx) => ok(await getYard(ctx)));

export const PUT: RequestHandler = endpoint(async (ctx, { request }) =>
	ok(await saveYard(ctx, await readBody(request, yardInput)))
);
