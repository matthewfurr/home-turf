import { endpoint } from '#lib/server/api/respond.ts';
import { answerWithRun } from '#lib/server/api/run-answer.ts';
import { markSkipped } from '#lib/server/services/lines.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = endpoint(async (ctx, { params }) => {
	const target = { occurrenceId: params.id, itemId: params.itemId };
	return answerWithRun(ctx, target, () => markSkipped(ctx, target));
});
