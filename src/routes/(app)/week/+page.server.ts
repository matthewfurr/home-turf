import { fail, redirect } from '@sveltejs/kit';
import { confirmation, unconfirmation } from '#lib/schemas/events.ts';
import { anchorForm, taskForm, taskPatch, taskWindow } from '#lib/schemas/tasks.ts';
import { AppError, type Ctx, type ErrorCode } from '#lib/server/context.ts';
import { db } from '#lib/server/db/index.ts';
import { checkInput, parseForm } from '#lib/server/forms.ts';
import { listAreas } from '#lib/server/services/areas.ts';
import { confirmEvent, listAnchorChoices, unconfirmEvent } from '#lib/server/services/events.ts';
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
import type { Actions, PageServerLoad, RequestEvent } from './$types';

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

const refusalStatus: Partial<Record<ErrorCode, number>> = {
	invalid: 422,
	unauthorized: 401,
	forbidden: 403,
	not_found: 404,
	conflict: 409
};

/** What a service said when it turned a change down. An error that is not that is thrown again. */
function refusal(e: unknown): { status: number; message: string; fields: Record<string, string> } {
	const status = e instanceof AppError && refusalStatus[e.code];
	if (!status) throw e;
	const fields = e.fields ?? { form: e.message };
	return { status, message: Object.values(fields)[0], fields };
}

async function findTask(ctx: Ctx, id: string): Promise<Task | undefined> {
	try {
		return await getTask(ctx, id);
	} catch (e) {
		if (e instanceof AppError && e.code === 'not_found') return undefined;
		throw e;
	}
}

/**
 * Changes a task, and says how that went. Neither part is there when the task no longer exists: it
 * has been dealt with, on another device or in another tab.
 */
async function change<T>(
	ctx: Ctx,
	id: string,
	action: () => Promise<T>
): Promise<{ changed?: T; refused?: ReturnType<typeof refusal> }> {
	try {
		return { changed: await action() };
	} catch (e) {
		const refused = refusal(e);
		return (await findTask(ctx, id)) ? { refused } : {};
	}
}

/** Marks the submitted task, and says so. */
async function mark(
	{ locals, request }: RequestEvent,
	action: (ctx: Ctx, id: string) => Promise<Task>,
	outcome: string
) {
	const ctx = context(locals);
	const id = submittedId(await request.formData());
	const { changed, refused } = await change(ctx, id, () => action(ctx, id));
	if (refused) return fail(refused.status, { refused: refused.message });
	return { message: changed && `“${changed.title}” is ${outcome}.` };
}

/** An event's card has room for one message, whichever date it is about. */
function eventProblem(id: string, e: unknown, { date, edge }: Record<string, string> = {}) {
	const { status, message, fields } = refusal(e);
	const [field] = Object.keys(fields);
	return fail(status, { problem: { event: id, message, field, date, edge } });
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
		saved: address.saved ? await findTask(ctx, address.saved) : undefined,
		eventChoices: address.add ? await listAnchorChoices(ctx) : []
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
			const { status, fields } = refusal(e);
			return fail(status, { task: '', fields, values: typed(data) });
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
		const { changed, refused } = await change(ctx, id, () => updateTask(ctx, id, form.value));
		if (refused) {
			return fail(refused.status, { task: id, fields: refused.fields, values: typed(data) });
		}
		close(url, changed);
	},
	reschedule: async ({ locals, request, url }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const id = submittedId(data);
		const form = parseForm(taskWindow, data);
		if (!form.ok) return fail(422, { task: id, fields: form.fields, values: form.values });
		const { changed, refused } = await change(ctx, id, () => rescheduleTask(ctx, id, form.value));
		if (refused) return fail(refused.status, { refused: refused.message });
		close(url, changed);
	},
	delete: async ({ locals, request, url }) => {
		const ctx = context(locals);
		const id = submittedId(await request.formData());
		const { refused } = await change(ctx, id, () => deleteTask(ctx, id));
		if (refused) return fail(refused.status, { refused: refused.message });
		close(url);
	},
	complete: (event) => mark(event, completeTask, 'done'),
	skip: (event) => mark(event, skipTask, 'skipped'),
	reopen: (event) => mark(event, reopenTask, 'to do again'),
	confirm: async ({ locals, request }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const id = submittedId(data);
		try {
			await confirmEvent(ctx, id, checkInput(confirmation, Object.fromEntries(data)));
		} catch (e) {
			return eventProblem(id, e, typed(data));
		}
	},
	unconfirm: async ({ locals, request }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const id = submittedId(data);
		try {
			await unconfirmEvent(ctx, id, checkInput(unconfirmation, Object.fromEntries(data)));
		} catch (e) {
			return eventProblem(id, e);
		}
	}
};
