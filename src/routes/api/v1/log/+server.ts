import { logListQuery } from '#lib/schemas/tasks.ts';
import { endpoint, ok, readQuery } from '#lib/server/api/respond.ts';
import { listLog } from '#lib/server/services/log.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx, { url }) =>
	ok(await listLog(ctx, readQuery(url, logListQuery)))
);
