// What the routes' load functions and form actions share.
import { error, redirect } from '@sveltejs/kit';
import { AppError, requireOwner, type Ctx } from './context';
import { db } from './db';

/** What the services need, after sending anyone who is not signed in to do so. */
export function context(locals: App.Locals): Ctx {
	if (!locals.actor) redirect(303, '/login');
	return { db, actor: locals.actor, now: new Date() };
}

/** The same, after turning everyone but the owner away with a 403. */
export function ownerContext(locals: App.Locals): Ctx {
	const ctx = context(locals);
	try {
		requireOwner(ctx);
	} catch (e) {
		if (e instanceof AppError) error(403, e.message);
		throw e;
	}
	return ctx;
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

/** Another tab may have got there first. The reloaded list then says so by itself. */
export function ignoreNotFound(e: unknown): void {
	if (!(e instanceof AppError && e.code === 'not_found')) throw e;
}
