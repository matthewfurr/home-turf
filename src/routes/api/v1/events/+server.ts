import { eventInput, eventListQuery } from '#lib/schemas/events.ts';
import { endpoint, ok, readBody, readQuery } from '#lib/server/api/respond.ts';
import { createEvent, listEvents } from '#lib/server/services/events.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx, { url }) =>
	ok(await listEvents(ctx, readQuery(url, eventListQuery)))
);

export const POST: RequestHandler = endpoint(async (ctx, { request }) =>
	ok(await createEvent(ctx, await readBody(request, eventInput)), 201)
);
