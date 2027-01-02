import { lineCorrection } from '#lib/schemas/lines.ts';
import { endpoint, readBody } from '#lib/server/api/respond.ts';
import { answerWithRun } from '#lib/server/api/run-answer.ts';
import { correctLine } from '#lib/server/services/lines.ts';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = endpoint(async (ctx, { params, request }) => {
	const patch = await readBody(request, lineCorrection);
	return answerWithRun(ctx, { lineId: params.id }, () => correctLine(ctx, params.id, patch));
});
