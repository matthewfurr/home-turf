import { soilListQuery } from '#lib/schemas/soil.ts';
import { endpoint, ok, readQuery } from '#lib/server/api/respond.ts';
import { listSoil } from '#lib/server/services/soil.ts';
import type { RequestHandler } from './$types';

/** Temperatures are in degrees Celsius. */
export const GET: RequestHandler = endpoint(async (ctx, { url }) =>
	ok(await listSoil(ctx, readQuery(url, soilListQuery)))
);
