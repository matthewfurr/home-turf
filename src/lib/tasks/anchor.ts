import { addDays, type PlainDate } from '../dates';
import type { YardEvent } from '../server/services/events';

/** What ties a task's due window to one edge of an event. */
export type Anchor = {
	eventId: string;
	edge: 'start' | 'end';
	offsetDays: number;
	windowDays: number;
};

/** The date of an event's edge: what happened if that is confirmed, what was expected if not. */
export function edgeDate(
	e: Pick<YardEvent, 'expectedStart' | 'expectedEnd' | 'actualStart' | 'actualEnd'>,
	edge: 'start' | 'end'
): PlainDate {
	return edge === 'start' ? (e.actualStart ?? e.expectedStart) : (e.actualEnd ?? e.expectedEnd);
}

/** The days a task anchored this way is due: `windowDays` of them, both ends counted. */
export function dueWindow(
	e: Parameters<typeof edgeDate>[0],
	a: Omit<Anchor, 'eventId'>
): { dueStart: PlainDate; dueEnd: PlainDate } {
	const dueStart = addDays(edgeDate(e, a.edge), a.offsetDays);
	return { dueStart, dueEnd: addDays(dueStart, a.windowDays - 1) };
}
