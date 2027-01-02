/** Whether what a `whenever` step waits for holds today, as far as the readings can say. */
import { addDays, type PlainDate } from '../../dates';
import type { Condition, Trigger } from '../../engine/types';
import type { Ctx } from '../context';
import type { MeasureRegistry } from '../engine/measures';
import type { StepRow } from './run-inputs';

type Whenever = Extract<Trigger, { kind: 'whenever' }>;

/** Whether what each `whenever` step waits for holds. Only this year's run can be set off today. */
export async function conditionsOf(
	ctx: Ctx,
	steps: StepRow[],
	season: number,
	today: PlainDate,
	registry: MeasureRegistry
): Promise<Record<string, Condition>> {
	if (season !== Number(today.slice(0, 4))) return {};
	const conditions: Record<string, Condition> = {};
	for (const { id, trigger, removedAt } of steps) {
		// A step that has left the program is not set off again.
		if (trigger.kind !== 'whenever' || removedAt) continue;
		const reading = await readingOver(ctx, trigger, today, registry);
		conditions[id] = reading === null ? 'not_known' : judge(trigger, reading);
	}
	return conditions;
}

function judge({ below, above }: Whenever, reading: number): Condition {
	const holds =
		(below === undefined || reading < below) && (above === undefined || reading > above);
	return holds ? 'holds' : 'does_not_hold';
}

/**
 * The sum or mean of a reading over the days before today. Null if any of them has none, since what
 * is missing could be what decides it.
 */
async function readingOver(
	ctx: Ctx,
	{ measure, lookbackDays, aggregate }: Whenever,
	today: PlainDate,
	registry: MeasureRegistry
): Promise<number | null> {
	if (!Object.hasOwn(registry, measure)) return null;
	const from = addDays(today, -lookbackDays);
	const days = await registry[measure].daily(ctx, from, addDays(today, -1));
	if (days.length < lookbackDays) return null;
	const sum = days.reduce((total, day) => total + day.value, 0);
	return aggregate === 'sum' ? sum : sum / days.length;
}
