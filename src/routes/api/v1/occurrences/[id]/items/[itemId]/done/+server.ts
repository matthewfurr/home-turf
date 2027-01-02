import { lineDone } from '#lib/schemas/lines.ts';
import { endpoint, readBody } from '#lib/server/api/respond.ts';
import { answerWithRun } from '#lib/server/api/run-answer.ts';
import { markDone } from '#lib/server/services/lines.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = endpoint(async (ctx, { params, request }) => {
	const input = await readBody(request, lineDone, { optional: true });
	const target = { occurrenceId: params.id, itemId: params.itemId };
	return answerWithRun(ctx, target, () => markDone(ctx, target, input));
});
