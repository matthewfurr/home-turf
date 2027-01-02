import { runAddress } from '#lib/schemas/programs.ts';
import { endpoint, ok } from '#lib/server/api/respond.ts';
import { checkInput } from '#lib/server/forms.ts';
import { readRun } from '#lib/server/services/runs.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = endpoint(async (ctx, { params }) => {
	const { season } = checkInput(runAddress, params);
	return ok(await readRun(ctx, params.id, season));
});
