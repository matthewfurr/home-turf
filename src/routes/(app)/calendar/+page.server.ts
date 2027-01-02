import { fail, redirect } from '@sveltejs/kit';
import { monthShowing, weeksOf } from '#lib/calendar/month.ts';
import { eventForm } from '#lib/schemas/events.ts';
import { parseForm } from '#lib/server/forms.ts';
import { context, submittedId, typed } from '#lib/server/route-helpers.ts';
import { listAreas } from '#lib/server/services/areas.ts';
import {
	createEvent,
	deleteEvent,
	getEvent,
	listAnchorChoices,
	listEvents,
	updateEvent,
	type YardEvent
} from '#lib/server/services/events.ts';
import { countAnchoredTasks, getTask, listTasks } from '#lib/server/services/tasks.ts';
import { yardToday } from '#lib/server/services/yard.ts';
import { change, ifThere, refusal, toolActions } from '#lib/server/tool-actions.ts';
import { edgeDate, isFixed } from '#lib/tasks/anchor.ts';
import { calendarHref, readAddress, type CalendarAddress } from './address';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, depends }) => {
	depends('app:today');
	const ctx = context(locals);
	const today = await yardToday(ctx);
	const address = readAddress(url.searchParams);
	const month = address.month ?? today.slice(0, 7);
	const weeks = weeksOf(month);
	const days = weeks.flat();
	const range = { from: days[0], to: days.at(-1)! };

	const [areas, events, tasks] = await Promise.all([
		listAreas(ctx, { includeArchived: true }),
		listEvents(ctx, range),
		listTasks(ctx, range)
	]);

	// A day that is not on the page cannot be open. Something can be added without choosing one.
	const nearest = days.includes(today) ? today : `${month}-01`;
	const day = days.find((d) => d === address.day) ?? (address.add && nearest);

	// What is open may since have been moved to another month.
	const { event: openEvent, task: openTask } = address;
	const event = openEvent && (await ifThere(() => getEvent(ctx, openEvent.id)));
	const task = openTask && (await ifThere(() => getTask(ctx, openTask.id)));

	return {
		today,
		month,
		weeks,
		areas,
		events,
		tasks,
		address: {
			...address,
			month,
			day,
			// A frost date or a milestone has no forms to open.
			event: event && (isFixed(event) ? { id: event.id } : openEvent),
			task: task && openTask
		} satisfies CalendarAddress,
		event,
		task,
		followers: event && openEvent?.panel === 'delete' ? await countAnchoredTasks(ctx, event.id) : 0,
		eventChoices: address.add === 'task' ? await listAnchorChoices(ctx) : []
	};
};

/** The page with an event open that has just been saved, in a month that shows it. */
function saved(url: URL, event: YardEvent): string {
	const { month, day } = readAddress(url.searchParams);
	const shown = monthShowing(month, edgeDate(event, 'start'), edgeDate(event, 'end'));
	return calendarHref({ month: shown, day, event: { id: event.id }, outcome: 'saved' });
}

export const actions: Actions = {
	...toolActions((url, { saved, deleted }) => {
		const { month, day } = readAddress(url.searchParams);
		if (!saved) return calendarHref({ month, day, outcome: deleted ? 'task-deleted' : undefined });
		const shown = monthShowing(month, saved.dueStart, saved.dueStart);
		return calendarHref({ month: shown, day, task: { id: saved.id }, outcome: 'saved' });
	}),
	createEvent: async ({ locals, request, url }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const form = parseForm(eventForm, data);
		if (!form.ok) return fail(422, { event: '', fields: form.fields, values: form.values });
		let created: YardEvent;
		try {
			created = await createEvent(ctx, form.value);
		} catch (e) {
			const { status, fields } = refusal(e);
			return fail(status, { event: '', fields, values: typed(data) });
		}
		redirect(303, saved(url, created));
	},
	updateEvent: async ({ locals, request, url }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const id = submittedId(data);
		const form = parseForm(eventForm, data);
		if (!form.ok) return fail(422, { event: id, fields: form.fields, values: form.values });
		const { changed, refused } = await change(
			() => getEvent(ctx, id),
			() => updateEvent(ctx, id, form.value)
		);
		if (refused) {
			return fail(refused.status, { event: id, fields: refused.fields, values: typed(data) });
		}
		const { month, day } = readAddress(url.searchParams);
		redirect(303, changed ? saved(url, changed) : calendarHref({ month, day }));
	},
	deleteEvent: async ({ locals, request, url }) => {
		const ctx = context(locals);
		const id = submittedId(await request.formData());
		const { refused } = await change(
			() => getEvent(ctx, id),
			() => deleteEvent(ctx, id)
		);
		if (refused) return fail(refused.status, { refused: refused.message });
		const { month, day } = readAddress(url.searchParams);
		redirect(303, calendarHref({ month, day, outcome: 'event-deleted' }));
	}
};
