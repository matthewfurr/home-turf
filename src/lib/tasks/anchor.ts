import { addDays, type PlainDate } from '../dates';
import type { YardEvent } from '../server/services/events';

/** What ties a task's due window to one edge of an event. */
export type Anchor = {
	eventId: string;
	edge: 'start' | 'end';
	offsetDays: number;
	windowDays: number;
};

/** Whether an event is a single day. One that is has a single confirmation too, not one per edge. */
export function isOneDay(e: Pick<YardEvent, 'expectedStart' | 'expectedEnd'>): boolean {
	return e.expectedStart === e.expectedEnd;
}

/** Whether an event is one of the frost dates, which belong to the yard profile and change there. */
export function isFrostDate(e: Pick<YardEvent, 'kind'>): boolean {
	return e.kind === 'last_spring_frost' || e.kind === 'first_fall_frost';
}

/** Whether an event is a milestone, which the readings look after. */
export function isMilestone(e: Pick<YardEvent, 'kind'>): boolean {
	return e.kind === 'milestone';
}

/** Whether an event can only be confirmed here, never edited or deleted. */
export function isFixed(e: Pick<YardEvent, 'kind'>): boolean {
	return isFrostDate(e) || isMilestone(e);
}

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
