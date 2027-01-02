import { programListQuery } from '#lib/schemas/programs.ts';
import { endpoint, ok, readQuery } from '#lib/server/api/respond.ts';
import { listPrograms } from '#lib/server/services/programs.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx, { url }) =>
	ok(await listPrograms(ctx, readQuery(url, programListQuery)))
);
