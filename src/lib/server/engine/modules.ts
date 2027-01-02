/** What a module gives the engine, and the modules there are. */
import type { z } from 'zod';
import type { PlainDate } from '../../dates';
import type { Entry, Finding, ItemFacts, LineOut, Rule } from '../../engine/types';
import type { Ctx } from '../context';

export type StepRef = { id: string; programId: string; position: number; title: string };
export type LineChange = {
	kind: 'done' | 'skipped' | 'reopened' | 'corrected';
	lineId: string;
	itemId: string;
	subject: string;
	payload: unknown;
	on: PlainDate | null;
	details: Record<string, unknown>;
};
export type EngineModule = {
	id: string;
	payload: z.ZodType;
	/** `details` is what was recorded when a line was done, for facts that rest on it. */
	describe(
		ctx: Ctx,
		payload: unknown,
		programId: string,
		details?: Record<string, unknown>
	): Promise<ItemFacts>;
	rules(ctx: Ctx, run: { programId: string; season: number }): Promise<Rule[]>;
	findings?(
		ctx: Ctx,
		run: { programId: string; season: number },
		lines: LineOut[]
	): Promise<Finding[]>;
	outside?(ctx: Ctx, subjects: string[], from: PlainDate, to: PlainDate): Promise<Entry[]>;
	pairs?(a: ItemFacts, b: ItemFacts): boolean;
	stepTitle(step: StepRef): string;
	stepSource(ctx: Ctx, step: StepRef): Promise<string>;
	occurrenceHref(o: { programId: string; season: number; occurrenceId: string }): string;
	onLine(ctx: Ctx, change: LineChange): Promise<void>;
};
export type ModuleRegistry = Record<string, EngineModule>;

/** None yet: the Lawn project adds the first. */
export const modules: ModuleRegistry = {};

export function findModule(registry: ModuleRegistry, id: string): EngineModule | undefined {
	// Only its own keys: 'constructor' is not a module.
	return Object.hasOwn(registry, id) ? registry[id] : undefined;
}

/** What the module makes of a payload, or null when it no longer fits what the module expects. */
export async function factsOf(
	ctx: Ctx,
	module: EngineModule,
	payload: unknown,
	programId: string,
	details?: Record<string, unknown>
): Promise<ItemFacts | null> {
	const parsed = await module.payload.safeParseAsync(payload);
	return parsed.success ? module.describe(ctx, parsed.data, programId, details) : null;
}
