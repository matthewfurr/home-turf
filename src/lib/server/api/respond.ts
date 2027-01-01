/** What every API answer looks like: `{ data }` or `{ error: { code, message, fields? } }`. */
import { withoutValues } from '../auth/query-errors';
import { AppError, type Ctx, type ErrorCode } from '../context';
import { db } from '../db/index';
import { checkInput } from '../forms';
import { z } from 'zod';

const statuses: Record<ErrorCode, number> = {
	invalid: 422,
	not_found: 404,
	forbidden: 403,
	conflict: 409,
	unauthorized: 401,
	unavailable: 503,
	rate_limited: 429
};

/** An `invalid` body that is refused for its size alone, which has a status of its own. */
class TooLarge extends AppError {
	constructor() {
		super('invalid', 'The body is too large.');
	}
}

// No CORS headers: this is for servers and scripts, not other sites' pages.
function send(body: unknown, status: number, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'cache-control': 'no-store',
			...headers
		}
	});
}

/** A body as it is, not wrapped in `data`: for the API's own description. */
export function unwrapped(body: unknown): Response {
	return send(body, 200);
}

export function ok(data: unknown, status = 200): Response {
	return send({ data: data ?? null }, status);
}

export function fail(err: unknown): Response {
	if (!(err instanceof AppError)) {
		console.error('API request failed:', withoutValues(err));
		return send({ error: { code: 'internal', message: 'Something went wrong.' } }, 500);
	}
	const { code, message, fields } = err;
	const headers: Record<string, string> = {};
	if (code === 'unauthorized') headers['www-authenticate'] = 'Bearer';
	// A key's requests are filled up again within the minute.
	if (code === 'rate_limited') headers['retry-after'] = '60';
	const status = err instanceof TooLarge ? 413 : statuses[code];
	return send({ error: { code, message, fields } }, status, headers);
}

/** For a method a route does not have. `allow` names the ones it does. */
export function methodNotAllowed(allow: string): Response {
	const error = { code: 'method_not_allowed', message: 'That method is not allowed here.' };
	return send({ error }, 405, { allow });
}

/**
 * A route handler: one that only an API key reaches, and that answers what it throws. The actor is
 * the hook's, from the key: nothing here reads a session.
 */
export function endpoint<E extends { locals: App.Locals }>(
	handler: (ctx: Ctx, event: E) => Promise<Response>
) {
	return async (event: E): Promise<Response> => {
		try {
			const { actor } = event.locals;
			if (actor?.type !== 'api_key') throw new AppError('unauthorized', 'Send an API key.');
			return await handler({ db, actor, now: new Date() }, event);
		} catch (e) {
			return fail(e);
		}
	};
}

const jsonObject = z.record(z.string(), z.unknown(), 'Send a JSON object.');

/**
 * The request's body, checked against a schema. It has to be a JSON object; where every field is
 * optional, `optional` lets no body at all stand for an empty one.
 */
export async function readBody<T>(
	request: Request,
	schema: z.ZodType<T>,
	{ optional = false } = {}
): Promise<T> {
	// The server's size limit shows as a failure to read, with the status on it.
	const text = await request.text().catch((error: { status?: unknown }) => {
		if (error.status === 413) throw new TooLarge();
		throw new AppError('invalid', 'The body could not be read.');
	});
	let body: unknown = {};
	if (text !== '' || !optional) {
		try {
			body = JSON.parse(text);
		} catch {
			throw new AppError('invalid', 'Send a JSON object.');
		}
	}
	// Checked first, so that an array or a lone value is not read as an object with nothing in it.
	checkInput(jsonObject, body);
	return checkInput(schema, body);
}

/** The query string, checked against a schema. Parameters the schema does not name are ignored. */
export function readQuery<T>(url: URL, schema: z.ZodType<T>): T {
	return checkInput(schema, Object.fromEntries(url.searchParams));
}
