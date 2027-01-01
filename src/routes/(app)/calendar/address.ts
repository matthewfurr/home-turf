import { resolve } from '$app/paths';
import { readMonth } from '#lib/calendar/month.ts';
import type { PlainDate } from '#lib/dates.ts';
import { actionAt, idOf, oneOf, taskPanels, type TaskPanel } from '#lib/page-address.ts';

const kinds = ['task', 'event'] as const;
const eventPanels = ['edit', 'delete'] as const;
export type EventPanel = (typeof eventPanels)[number];
const outcomes = ['saved', 'task-deleted', 'event-deleted'] as const;

/** Everything the page shows is in its address, so it works without JavaScript and survives a reload. */
export type CalendarAddress = {
	/** 'YYYY-MM'. Left out, it is the month it is now. */
	month?: string;
	/** The day that is open, or that what is open was opened from. */
	day?: PlainDate;
	/** The form open to add something to the day. */
	add?: (typeof kinds)[number];
	/** The one event or task that is open, and the form open in it. */
	event?: { id: string; panel?: EventPanel };
	task?: { id: string; panel?: TaskPanel };
	/** What a form that has just closed did. */
	outcome?: (typeof outcomes)[number];
};

export function readAddress(params: URLSearchParams): CalendarAddress {
	const add = oneOf(kinds, params.get('add'));
	const event = add ? undefined : idOf(params.get('event'));
	const task = add || event ? undefined : idOf(params.get('task'));
	const open = params.get('open');
	return {
		month: readMonth(params.get('month')),
		day: params.get('day') ?? undefined,
		add,
		event: event ? { id: event, panel: oneOf(eventPanels, open) } : undefined,
		task: task ? { id: task, panel: oneOf(taskPanels, open) } : undefined,
		outcome: oneOf(outcomes, params.get('outcome'))
	};
}

function query({ month, day, add, event, task, outcome }: CalendarAddress): string {
	const given = {
		month,
		day,
		add,
		event: event?.id,
		task: task?.id,
		open: event?.panel ?? task?.panel,
		outcome
	};
	const params = new URLSearchParams();
	for (const [name, value] of Object.entries(given)) if (value) params.set(name, value);
	return params.toString();
}

export function calendarHref(address: CalendarAddress): string {
	const search = query(address);
	return resolve('/(app)/calendar') + (search && `?${search}`);
}

/** Where a form posts to. The page it comes back to is the one at `address`. */
export function calendarAction(name: string, address: CalendarAddress): string {
	return actionAt(name, query(address));
}

/** What is open beside the month, as one word that changes when it does. */
export function openedAt({ day, add, event, task }: CalendarAddress): string | undefined {
	if (add) return `add-${add}`;
	if (event) return `event-${event.id}`;
	if (task) return `task-${task.id}`;
	return day && `day-${day}`;
}
