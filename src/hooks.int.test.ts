import { inspect } from 'node:util';
import { DrizzleQueryError } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createApiKey } from '#lib/server/services/apiKeys.ts';
import { createOwner } from '#lib/server/services/accounts.ts';
import { setupTestDb } from '#lib/server/testing/db.ts';

// The hooks use the app's own database, so they are loaded once that is the test's.
let hooks: typeof import('./hooks.server');
let t: Awaited<ReturnType<typeof setupTestDb>>;
let key: string;

beforeAll(async () => {
	t = await setupTestDb();
	vi.stubEnv('DATABASE_URL', t.url);
	hooks = await import('./hooks.server');
	const sam = { name: 'Sam', email: 'sam@example.com', password: 'correct horse' };
	const { id } = await createOwner(t.db, sam);
	const owner = { type: 'user', id, name: 'Sam', role: 'owner' } as const;
	// A name that would make a second line in the log if it were written as it is.
	key = (await createApiKey(t.ctx(owner), { name: 'Home\nAssistant' })).key;
});
afterEach(() => void vi.restoreAllMocks());
afterAll(async () => {
	await (await import('#lib/server/db/index.ts')).closeDb();
	vi.unstubAllEnvs();
	await t.drop();
});

/** Sends a request through the hook, to a route that gives `answer`. */
async function send(
	path: string,
	routeId: string | null,
	init: RequestInit = {},
	answer = new Response('{}')
): Promise<Response> {
	const url = new URL(path, process.env.ORIGIN);
	const event = {
		url,
		route: { id: routeId },
		request: new Request(url, init),
		locals: {},
		getClientAddress: () => '192.0.2.1'
	};
	return hooks.handle({ event, resolve: () => answer } as never);
}

test('a change over the API leaves one line, with the key by name and nothing it sent', async () => {
	const log = vi.spyOn(console, 'log').mockImplementation(() => {});
	await send(
		'/api/v1/tasks/secret-id',
		'/api/v1/tasks/[id]',
		{
			method: 'PATCH',
			headers: { authorization: `Bearer ${key}` },
			body: JSON.stringify({ notes: 'secret-notes' })
		},
		new Response('{}', { status: 422 })
	);
	expect(log.mock.calls).toEqual([
		['API: PATCH /api/v1/tasks/[id] by "Home\\nAssistant", answered 422']
	]);
});

test('a refused change is logged without the key, and reading is not logged', async () => {
	const log = vi.spyOn(console, 'log').mockImplementation(() => {});
	const authorization = `Bearer ${key.slice(0, -1)}`;
	const refused = await send('/api/v1/tasks', '/api/v1/tasks', {
		method: 'POST',
		headers: { authorization }
	});
	expect(refused.status).toBe(401);
	await send('/api/v1/secret', null, {
		method: 'DELETE',
		headers: { authorization: `Bearer ${key}` }
	});
	await send('/api/v1/tasks', '/api/v1/tasks', { headers: { authorization: `Bearer ${key}` } });
	expect(log.mock.calls).toEqual([
		['API: POST /api/v1/tasks by no valid key, answered 401'],
		['API: DELETE no such route by "Home\\nAssistant", answered 404']
	]);
});

test('pages carry the baseline headers', async () => {
	const { headers } = await send('/login', '/(auth)/login');
	expect(Object.fromEntries(headers)).toMatchObject({
		'x-content-type-options': 'nosniff',
		'referrer-policy': 'same-origin',
		'x-frame-options': 'DENY'
	});
});

test('an unexpected error is logged without the values of its query', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const error = new DrizzleQueryError('select 1', ['secret-value'], new Error('connection lost'));
	await hooks.handleError({ kind: 'unknown', error } as never);
	const output = inspect(log.mock.calls, { depth: 10 });
	expect(output).toContain('Failed query: select 1');
	expect(output).toContain('connection lost');
	expect(output).not.toContain('secret-value');
});

test('an expected error, such as a missing page, is not logged', async () => {
	const log = vi.spyOn(console, 'error').mockImplementation(() => {});
	const notFound = { status: 404, message: 'Not Found' };
	await hooks.handleError({ kind: 'framework', error: notFound } as never);
	await hooks.handleError({ kind: 'app', error: { status: 403, message: 'No.' } } as never);
	expect(log).not.toHaveBeenCalled();
});
