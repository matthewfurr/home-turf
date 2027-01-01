import { areaPatch } from '#lib/schemas/areas.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { archiveArea, getArea, updateArea } from '#lib/server/services/areas.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx, { params }) =>
	ok(await getArea(ctx, params.id))
);

export const PATCH: RequestHandler = endpoint(async (ctx, { params, request }) =>
	ok(await updateArea(ctx, params.id, await readBody(request, areaPatch)))
);

/** Archives the area: what points at it is kept. */
export const DELETE: RequestHandler = endpoint(async (ctx, { params }) =>
	ok(await archiveArea(ctx, params.id))
);
