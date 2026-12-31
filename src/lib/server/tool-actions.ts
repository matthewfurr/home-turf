import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { confirmation, unconfirmation } from '../schemas/events';
import { anchorForm, taskForm, taskPatch, taskWindow } from '../schemas/tasks';
import { eventText } from '../tasks/event-text';
import { AppError, type Ctx, type ErrorCode } from './context';
import { db } from './db';
import { checkInput, parseForm } from './forms';
import { confirmEvent, unconfirmEvent, type YardEvent } from './services/events';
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
} from './services/tasks';
import { yardToday } from './services/yard';

export function context(locals: App.Locals): Ctx {
	if (!locals.actor) redirect(303, '/login');
	return { db, actor: locals.actor, now: new Date() };
}

export function submittedId(data: FormData): string {
	const id = data.get('id');
	return typeof id === 'string' ? id : '';
}

/** What was typed, to fill the form in again. */
export function typed(data: FormData): Record<string, string> {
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

type Refusal = { status: number; message: string; fields: Record<string, string> };

/** What a service said when it turned a change down. An error that is not that is thrown again. */
export function refusal(e: unknown): Refusal {
	const status = e instanceof AppError && refusalStatus[e.code];
	if (!status) throw e;
	const fields = e.fields ?? { form: e.message };
	return { status, message: Object.values(fields)[0], fields };
}

/** What `get` finds, or undefined if there is no such thing. */
export async function ifThere<T>(get: () => Promise<T>): Promise<T | undefined> {
	try {
		return await get();
	} catch (e) {
		if (e instanceof AppError && e.code === 'not_found') return undefined;
		throw e;
	}
}

/**
 * Makes a change to something, and says how that went. Neither part is there when `find` no longer
 * finds it: it has been dealt with, on another device or in another tab.
 */
export async function change<T>(
	find: () => Promise<unknown>,
	action: () => Promise<T>
): Promise<{ changed?: T; refused?: Refusal }> {
	try {
		return { changed: await action() };
	} catch (e) {
		const refused = refusal(e);
		return (await ifThere(find)) ? { refused } : {};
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
	const { changed, refused } = await change(
		() => getTask(ctx, id),
		() => action(ctx, id)
	);
	if (refused) return fail(refused.status, { refused: refused.message });
	return { message: changed && `“${changed.title}” is ${outcome}.` };
}

/** Confirms the submitted event or takes that back, and says how it stands then. */
async function settle(
	{ locals, request }: RequestEvent,
	action: (ctx: Ctx, id: string, input: Record<string, unknown>) => Promise<YardEvent>
) {
	const ctx = context(locals);
	const data = await request.formData();
	const id = submittedId(data);
	try {
		const event = await action(ctx, id, Object.fromEntries(data));
		return { message: `“${event.title}” is saved. ${eventText(event, await yardToday(ctx))}.` };
	} catch (e) {
		// An event's card has room for one message, whichever date it is about.
		const { status, message, fields } = refusal(e);
		const [field] = Object.keys(fields);
		const { date, edge } = typed(data);
		return fail(status, { problem: { event: id, message, field, date, edge } });
	}
}

/** How a form that closes ended. Neither is there if the task turned out to be gone already. */
export type Closed = { saved?: Task; deleted?: boolean };

/**
 * What `TaskForm`, `TaskRow` and `EventCard` post to, for a page that shows them. `back` is the
 * address the page goes to once a form that was open in it is finished with.
 */
export function toolActions(back: (url: URL, closed: Closed) => string) {
	function close(url: URL, closed: Closed): never {
		redirect(303, back(url, closed));
	}

	return {
		create: async ({ locals, request, url }: RequestEvent) => {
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
			close(url, { saved: created });
		},
		/** Without JavaScript, this is how the form shows the dates a task would get. Nothing is saved. */
		preview: async ({ locals, request }: RequestEvent) => {
			context(locals);
			const data = await request.formData();
			const form = parseForm(anchorForm, data);
			return { task: '', fields: form.ok ? {} : form.fields, values: typed(data) };
		},
		update: async ({ locals, request, url }: RequestEvent) => {
			const ctx = context(locals);
			const data = await request.formData();
			const id = submittedId(data);
			const form = parseForm(taskPatch, data);
			if (!form.ok) return fail(422, { task: id, fields: form.fields, values: form.values });
			const { changed, refused } = await change(
				() => getTask(ctx, id),
				() => updateTask(ctx, id, form.value)
			);
			if (refused) {
				return fail(refused.status, { task: id, fields: refused.fields, values: typed(data) });
			}
			close(url, { saved: changed });
		},
		reschedule: async ({ locals, request, url }: RequestEvent) => {
			const ctx = context(locals);
			const data = await request.formData();
			const id = submittedId(data);
			const form = parseForm(taskWindow, data);
			if (!form.ok) return fail(422, { task: id, fields: form.fields, values: form.values });
			const { changed, refused } = await change(
				() => getTask(ctx, id),
				() => rescheduleTask(ctx, id, form.value)
			);
			if (refused) return fail(refused.status, { refused: refused.message });
			close(url, { saved: changed });
		},
		delete: async ({ locals, request, url }: RequestEvent) => {
			const ctx = context(locals);
			const id = submittedId(await request.formData());
			const { refused } = await change(
				() => getTask(ctx, id),
				() => deleteTask(ctx, id)
			);
			if (refused) return fail(refused.status, { refused: refused.message });
			close(url, { deleted: true });
		},
		complete: (event: RequestEvent) => mark(event, completeTask, 'done'),
		skip: (event: RequestEvent) => mark(event, skipTask, 'skipped'),
		reopen: (event: RequestEvent) => mark(event, reopenTask, 'to do again'),
		confirm: (event: RequestEvent) =>
			settle(event, (ctx, id, input) => confirmEvent(ctx, id, checkInput(confirmation, input))),
		unconfirm: (event: RequestEvent) =>
			settle(event, (ctx, id, input) => unconfirmEvent(ctx, id, checkInput(unconfirmation, input)))
	};
}
