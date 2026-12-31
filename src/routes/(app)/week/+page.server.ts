import { fail, redirect } from '@sveltejs/kit';
import { addDays } from '#lib/dates.ts';
import { confirmation } from '#lib/schemas/events.ts';
import { anchorForm, taskForm, taskPatch, taskWindow } from '#lib/schemas/tasks.ts';
import { AppError, type Ctx, type ErrorCode } from '#lib/server/context.ts';
import { db } from '#lib/server/db/index.ts';
import { parseForm } from '#lib/server/forms.ts';
import { listAreas } from '#lib/server/services/areas.ts';
import { confirmEvent, listEvents, updateEvent } from '#lib/server/services/events.ts';
import {
	completeTask,
	createTask,
	deleteTask,
	getTask,
	reopenTask,
	rescheduleTask,
	skipTask,
	updateTask,
	type Task
} from '#lib/server/services/tasks.ts';
import { weekView } from '#lib/server/services/week.ts';
import { readAddress, weekHref } from './address';
import type { Actions, PageServerLoad } from './$types';

function context(locals: App.Locals): Ctx {
	if (!locals.actor) redirect(303, '/login');
	return { db, actor: locals.actor, now: new Date() };
}

function submittedId(data: FormData): string {
	const id = data.get('id');
	return typeof id === 'string' ? id : '';
}

/** What was typed, to fill the form in again. */
function typed(data: FormData): Record<string, string> {
	const values: Record<string, string> = {};
	for (const [name, value] of data) if (typeof value === 'string') values[name] = value;
	return values;
}

/** Turns an expected refusal into nothing. Anything else is still an error. */
function ignore(...codes: ErrorCode[]) {
	return (e: unknown): undefined => {
		if (!(e instanceof AppError && codes.includes(e.code))) throw e;
	};
}

/** Another tab, or someone else, may have got there first. The reloaded lists then say so. */
const ignoreGone = ignore('not_found', 'conflict');

/** What to say about each field when a service turned down what was sent. */
function refusal(e: unknown): Record<string, string> {
	if (!(e instanceof AppError && ['invalid', 'not_found'].includes(e.code))) throw e;
	return e.fields ?? { form: e.message };
}

/** An event's card has room for one message, whichever date it is about. */
function eventProblem(id: string, fields: Record<string, string>, date?: string) {
	return fail(422, { problem: { event: id, message: Object.values(fields)[0], date } });
}

export const load: PageServerLoad = async ({ locals, url, depends }) => {
	depends('app:today');
	const ctx = context(locals);
	const address = readAddress(url.searchParams);
	const areas = await listAreas(ctx, { includeArchived: true });
	// An area that is not there narrows nothing.
	const area = areas.find(({ id }) => id === address.area)?.id;
	const week = await weekView(ctx, { areaId: area });
	return {
		...week,
		areas,
		address: { ...address, area },
		saved: address.saved ? await getTask(ctx, address.saved).catch(ignoreGone) : undefined,
		// What a new task can follow: from what has just ended to next year's.
		eventChoices: address.add
			? await listEvents(ctx, { from: addDays(week.today, -30), to: addDays(week.today, 365) })
			: []
	};
};

/** Back to the lists as they were, with the form closed. */
function close(url: URL, saved?: Task): never {
	const { list, area } = readAddress(url.searchParams);
	redirect(303, weekHref({ list, area, saved: saved?.id }));
}

export const actions: Actions = {
	create: async ({ locals, request, url }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const form = parseForm(taskForm, data);
		if (!form.ok) return fail(422, { task: '', fields: form.fields, values: form.values });
		let created: Task;
		try {
			created = await createTask(ctx, form.value);
		} catch (e) {
			return fail(422, { task: '', fields: refusal(e), values: typed(data) });
		}
		close(url, created);
	},
	/** Without JavaScript, this is how the form shows the dates a task would get. Nothing is saved. */
	preview: async ({ locals, request }) => {
		context(locals);
		const data = await request.formData();
		const form = parseForm(anchorForm, data);
		return { task: '', fields: form.ok ? {} : form.fields, values: typed(data) };
	},
	update: async ({ locals, request, url }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const id = submittedId(data);
		const form = parseForm(taskPatch, data);
		if (!form.ok) return fail(422, { task: id, fields: form.fields, values: form.values });
		let updated: Task | undefined;
		try {
			updated = await updateTask(ctx, id, form.value).catch(ignoreGone);
		} catch (e) {
			return fail(422, { task: id, fields: refusal(e), values: typed(data) });
		}
		close(url, updated);
	},
	reschedule: async ({ locals, request, url }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const id = submittedId(data);
		const form = parseForm(taskWindow, data);
		if (!form.ok) return fail(422, { task: id, fields: form.fields, values: form.values });
		close(url, await rescheduleTask(ctx, id, form.value).catch(ignoreGone));
	},
	delete: async ({ locals, request, url }) => {
		const ctx = context(locals);
		await deleteTask(ctx, submittedId(await request.formData())).catch(ignoreGone);
		close(url);
	},
	complete: async ({ locals, request }) => {
		const ctx = context(locals);
		const id = submittedId(await request.formData());
		const task = await completeTask(ctx, id).catch(ignoreGone);
		return { message: task && `“${task.title}” is done.` };
	},
	skip: async ({ locals, request }) => {
		const ctx = context(locals);
		const task = await skipTask(ctx, submittedId(await request.formData())).catch(ignoreGone);
		return { message: task && `“${task.title}” is skipped.` };
	},
	reopen: async ({ locals, request }) => {
		const ctx = context(locals);
		const task = await reopenTask(ctx, submittedId(await request.formData())).catch(ignoreGone);
		return { message: task && `“${task.title}” is to do again.` };
	},
	confirm: async ({ locals, request }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const id = submittedId(data);
		const { date } = typed(data);
		const form = parseForm(confirmation, data);
		if (!form.ok) return eventProblem(id, form.fields, date);
		try {
			return { event: await confirmEvent(ctx, id, form.value) };
		} catch (e) {
			return eventProblem(id, refusal(e), date);
		}
	},
	unconfirm: async ({ locals, request }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const id = submittedId(data);
		const form = parseForm(confirmation.pick({ edge: true }), data);
		if (!form.ok) return eventProblem(id, form.fields);
		const { edge } = form.value;
		try {
			await updateEvent(ctx, id, {
				actualStart: edge === 'end' ? undefined : null,
				actualEnd: edge === 'start' ? undefined : null
			});
		} catch (e) {
			return eventProblem(id, refusal(e));
		}
	}
};
