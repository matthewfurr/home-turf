import { itemPatch } from '#lib/schemas/programs.ts';
import { endpoint, ok, readBody } from '#lib/server/api/respond.ts';
import { deleteItem, updateItem } from '#lib/server/services/programs.ts';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = endpoint(async (ctx, { params, request }) =>
	ok(await updateItem(ctx, params.id, await readBody(request, itemPatch)))
);

export const DELETE: RequestHandler = endpoint(async (ctx, { params }) =>
	ok(await deleteItem(ctx, params.id))
);
