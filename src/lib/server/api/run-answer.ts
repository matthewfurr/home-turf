/** What an action on a line answers with, so that a client sees what it did in one round trip. */
import type { Ctx } from '../context';
import { runOfTarget } from '../services/occurrence-read';
import { readRun } from '../services/runs';
import { ok } from './respond';

export async function answerWithRun(
	ctx: Ctx,
	target: Parameters<typeof runOfTarget>[1],
	act: () => Promise<void>
): Promise<Response> {
	// Asked before the change, which leaves a line in the run it was in.
	const { programId, season } = await runOfTarget(ctx, target);
	await act();
	return ok(await readRun(ctx, programId, season));
}
