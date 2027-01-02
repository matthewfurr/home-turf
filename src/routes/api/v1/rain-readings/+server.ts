import { rainListQuery } from '#lib/schemas/rain.ts';
import { endpoint, ok, readQuery } from '#lib/server/api/respond.ts';
import { listRain } from '#lib/server/services/rain.ts';
import type { RequestHandler } from './$types';

/** Rainfall is in millimeters. */
export const GET: RequestHandler = endpoint(async (ctx, { url }) =>
	ok(await listRain(ctx, readQuery(url, rainListQuery)))
);
