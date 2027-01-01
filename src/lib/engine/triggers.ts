import type { Watch } from './milestones';

/** What tells one watched reading's milestones from another's. A year has one of each. */
export function seriesOf({ measure, direction, value }: Watch): string {
	return `milestone:${measure}:${direction}:${value.toFixed(1)}`;
}
