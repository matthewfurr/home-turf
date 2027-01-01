import { unconfirmation } from '#lib/schemas/events.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { unconfirmEvent } from '#lib/server/services/events.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = endpoint(async (ctx, { params, request }) =>
	ok(await unconfirmEvent(ctx, params.id, await readBody(request, unconfirmation)))
);
