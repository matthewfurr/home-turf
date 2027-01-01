import { areaInput } from '#lib/schemas/areas.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { createArea, listAreas } from '#lib/server/services/areas.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx) => ok(await listAreas(ctx)));

export const POST: RequestHandler = endpoint(async (ctx, { request }) =>
	ok(await createArea(ctx, await readBody(request, areaInput)), 201)
);
