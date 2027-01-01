import { eventPatch } from '#lib/schemas/events.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { deleteEvent, getEvent, updateEvent } from '#lib/server/services/events.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx, { params }) =>
	ok(await getEvent(ctx, params.id))
);

export const PATCH: RequestHandler = endpoint(async (ctx, { params, request }) =>
	ok(await updateEvent(ctx, params.id, await readBody(request, eventPatch)))
);

export const DELETE: RequestHandler = endpoint(async (ctx, { params }) =>
	ok(await deleteEvent(ctx, params.id))
);
