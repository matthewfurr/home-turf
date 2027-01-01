import { formatDate, formatDateRange, type PlainDate } from '../dates';
import type { YardEvent } from '../server/services/events';
import { isOneDay } from './anchor';

type Dates = Pick<YardEvent, 'expectedStart' | 'expectedEnd' | 'actualStart' | 'actualEnd'>;

/** What is expected of an event and what is confirmed, in a few words. */
export function eventText(e: Dates, today: PlainDate): string {
	const { expectedStart, expectedEnd, actualStart, actualEnd } = e;
	if (!actualStart && !actualEnd) {
		return `Expected ${formatDateRange(expectedStart, expectedEnd, today)}`;
	}
	if (isOneDay(e)) return `Happened ${formatDate((actualStart ?? actualEnd)!, today)}`;
	const start = actualStart
		? `Started ${formatDate(actualStart, today)}`
		: `Expected to start ${formatDate(expectedStart, today)}`;
	const end = actualEnd
		? `finished ${formatDate(actualEnd, today)}`
		: `expected to finish ${formatDate(expectedEnd, today)}`;
	return `${start}, ${end}`;
}
