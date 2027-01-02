import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import {
	expect,
	test,
	type APIRequestContext,
	type APIResponse,
	type Browser,
	type Page
} from '@playwright/test';
import postgres from 'postgres';
import { addDays, todayInZone } from '../src/lib/dates';
import { databaseUrls } from './database';
import { ownerSession } from './helpers';

// Nothing here is signed in: a request is let in by its key or not at all. The owner's session is
// used only for the Settings page, in contexts of its own.
const signedOut = { cookies: [], origins: [] };
test.use({ storageState: signedOut });

// Other specs use the same install, so what is made here is named for this run and removed after.
const run = randomUUID().slice(0, 8);
const today = todayInZone(new Date(), 'America/New_York');
const sql = postgres(databaseUrls.shared, { max: 1 });

// What a browser sends with a plain form post.
const formHeaders = { origin: 'http://localhost:4173', accept: 'text/html' };

/** Every request that changes something has to say it is JSON, with a body or without one. */
const withKey = (key: string) => ({
	authorization: `Bearer ${key}`,
	'content-type': 'application/json'
});

let headers: Record<string, string>;

type Row = {
	id: string;
	dueStart: string;
	title: string;
	notes: string;
	archivedAt: string | null;
	origin: string;
};
type Problem = { code: string; fields?: Record<string, string> };

/** What an answer held: `data` of one that worked, `error` of one that did not. */
async function answer<T = Row>(res: APIResponse): Promise<{ data: T; error: Problem }> {
	return res.json() as Promise<{ data: T; error: Problem }>;
}

async function asOwner(browser: Browser, options: { javaScriptEnabled?: boolean } = {}) {
	const context = await browser.newContext({ storageState: ownerSession, ...options });
	return { context, page: await context.newPage() };
}

/** Makes a key on the Settings page and gives its value, which is shown this once. */
async function createKey(page: Page, name: string): Promise<string> {
	await page.goto('/settings/api-keys');
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Name', { exact: true }).fill(name);
	await page.getByRole('button', { name: 'Create key' }).click();
	return page.getByLabel('API key', { exact: true }).inputValue();
}

async function revoke(page: Page, name: string) {
	await page.getByText(`Revoke ${name}`, { exact: true }).click();
	await page.getByRole('button', { name: `Yes, revoke ${name}` }).click();
	await expect(page.getByText(`Revoke ${name}`, { exact: true })).toHaveCount(0);
}

async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
}

async function expectUnauthorized(request: APIRequestContext, authorization?: string) {
	const res = await request.get('/api/v1/tasks', {
		headers: authorization ? { authorization } : {},
		maxRedirects: 0
	});
	expect(res.status(), authorization).toBe(401);
	expect(res.headers()['www-authenticate']).toBe('Bearer');
	expect(res.headers()['content-type']).toBe('application/json; charset=utf-8');
	expect(res.headers()['cache-control']).toBe('no-store');
	expect(await answer(res)).toMatchObject({ error: { code: 'unauthorized' } });
}

test.beforeAll(async ({ browser }) => {
	const { context, page } = await asOwner(browser);
	headers = withKey(await createKey(page, 'e2e key'));
	await context.close();
});

test.afterAll(async () => {
	const mine = `%${run}%`;
	await sql`delete from log_entry where task_title like ${mine}`;
	await sql`delete from task where title like ${mine}`;
	await sql`delete from event where title like ${mine}`;
	await sql`delete from area where name like ${mine}`;
	await sql`delete from apikey where name like 'e2e%'`;
	await sql.end();
});

test('no key, a bad key and a revoked key all get 401', async ({ request, browser }) => {
	await expectUnauthorized(request);
	await expectUnauthorized(request, 'Bearer');
	await expectUnauthorized(request, 'Bearer ht_nonsense');
	await expectUnauthorized(request, `Basic ${headers.authorization.split(' ')[1]}`);

	const { context, page } = await asOwner(browser);
	const key = await createKey(page, 'e2e revoked');
	expect((await request.get('/api/v1/tasks', { headers: withKey(key) })).status()).toBe(200);
	await revoke(page, 'e2e revoked');
	await expectUnauthorized(request, `Bearer ${key}`);
	await context.close();
});

test('a signed-in browser without a key gets 401 too', async ({ browser }) => {
	const { context } = await asOwner(browser);
	await expectUnauthorized(context.request);
	const posted = await context.request.post('/api/v1/tasks', {
		headers: { 'content-type': 'application/json' },
		data: { title: `Ridden ${run}`, dueStart: today, dueEnd: today }
	});
	expect(posted.status()).toBe(401);
	await context.close();
});

test('create, list and complete a task', async ({ request }) => {
	const title = `Mow ${run}`;
	const made = await request.post('/api/v1/tasks', {
		headers,
		// Where a task came from is not the caller's to say.
		data: { title, dueStart: today, dueEnd: today, origin: 'ai' }
	});
	expect(made.status()).toBe(201);
	expect(made.headers()['cache-control']).toBe('no-store');
	expect(made.headers()['content-type']).toBe('application/json; charset=utf-8');
	expect(made.headers()['access-control-allow-origin']).toBeUndefined();
	const { data } = await answer(made);
	expect(data.origin).toBe('manual');

	const listed = await request.get(`/api/v1/tasks?status=todo&from=${today}&to=${today}`, {
		headers
	});
	expect((await answer<Row[]>(listed)).data.map(({ id }) => id)).toContain(data.id);

	const address = `/api/v1/tasks/${data.id}`;
	const renamed = await request.patch(address, { headers, data: { notes: 'Front and back' } });
	expect((await answer(renamed)).data).toMatchObject({ title, notes: 'Front and back' });
	const moved = await request.post(`${address}/reschedule`, {
		headers,
		data: { dueStart: today, dueEnd: addDays(today, 1) }
	});
	expect((await answer(moved)).data).toMatchObject({ pinned: true, dueEnd: addDays(today, 1) });

	expect((await request.post(`${address}/done`, { headers })).status()).toBe(200);
	const again = await request.post(`${address}/done`, { headers });
	expect(again.status()).toBe(409);
	expect((await answer(again)).error.code).toBe('conflict');
	const log = await answer<unknown[]>(
		await request.get(`/api/v1/log?taskId=${data.id}`, { headers })
	);
	expect(log.data[0]).toMatchObject({ action: 'done', actorType: 'api_key', actorName: 'e2e key' });

	expect((await request.post(`${address}/reopen`, { headers })).status()).toBe(200);
	expect((await request.post(`${address}/skip`, { headers })).status()).toBe(200);
	const deleted = await request.delete(address, { headers });
	expect([deleted.status(), await deleted.json()]).toEqual([200, { data: null }]);
	expect((await request.get(address, { headers })).status()).toBe(404);
});

test('validation errors are 422 with field messages', async ({ request }) => {
	const refused = async (res: Awaited<ReturnType<typeof request.get>>) => {
		expect(res.status(), res.url()).toBe(422);
		const { error } = await answer(res);
		expect(error.code).toBe('invalid');
		return error.fields;
	};

	const empty = await request.post('/api/v1/tasks', { headers, data: {} });
	expect(await refused(empty)).toMatchObject({ title: 'Enter a title.' });
	for (const data of ['{', '[]', '"text"', 'null', '']) {
		const res = await request.post('/api/v1/tasks', { headers, data: Buffer.from(data) });
		await refused(res);
	}
	await refused(await request.get('/api/v1/events', { headers }));
	await refused(await request.get('/api/v1/soil-readings?from=2027-01-01', { headers }));
	for (const query of ['limit=0', 'limit=1001', 'limit=ten', 'offset=-1', 'status=', 'from=soon']) {
		await refused(await request.get(`/api/v1/tasks?${query}`, { headers }));
	}
	const ignored = await request.get('/api/v1/tasks?limit=1000&colour=green', { headers });
	expect(ignored.status()).toBe(200);
});

test('a NUL in a body, a query or a path is refused, not a server error', async ({ request }) => {
	const title = await request.post('/api/v1/tasks', {
		headers,
		data: { title: 'a\0b', dueStart: today, dueEnd: today }
	});
	expect(title.status()).toBe(422);
	expect((await answer(title)).error.fields).toHaveProperty('title');
	expect((await request.get('/api/v1/tasks?areaId=%00', { headers })).status()).toBe(422);
	for (const path of ['tasks/%00', 'areas/%00', 'events/%00']) {
		const res = await request.get(`/api/v1/${path}`, { headers });
		expect(res.status(), path).toBe(404);
	}
	for (const path of ['tasks/%00/done', 'events/%00/unconfirm']) {
		const res = await request.post(`/api/v1/${path}`, { headers, data: { edge: 'end' } });
		expect(res.status(), path).toBe(404);
	}
});

test('unknown ids and addresses are 404, and unknown methods 405', async ({ request }) => {
	const res = await request.get(`/api/v1/tasks/${randomUUID()}`, { headers });
	expect(res.status()).toBe(404);
	expect((await answer(res)).error.code).toBe('not_found');

	const method = await request.delete('/api/v1/yard', { headers });
	expect(method.status()).toBe(405);
	expect(method.headers()['content-type']).toBe('application/json; charset=utf-8');
	expect((await answer(method)).error.code).toBe('method_not_allowed');
});

test('confirming an event over the API moves its anchored task', async ({ request }) => {
	const event = await request.post('/api/v1/events', {
		headers,
		data: {
			title: `Bloom ${run}`,
			expectedStart: addDays(today, 10),
			expectedEnd: addDays(today, 30)
		}
	});
	expect(event.status()).toBe(201);
	const { data: bloom } = await answer(event);
	const task = await request.post('/api/v1/tasks', {
		headers,
		data: {
			title: `Prune ${run}`,
			// Not the caller's to say: the app works the dates out, and the task is not pinned.
			pinned: true,
			status: 'done',
			anchor: { eventId: bloom.id, edge: 'end', offsetDays: 0 }
		}
	});
	const { data: prune } = await answer(task);
	expect(prune).toMatchObject({ pinned: false, status: 'todo', dueStart: addDays(today, 30) });

	const date = addDays(today, 12);
	const confirmed = await request.post(`/api/v1/events/${bloom.id}/confirm`, {
		headers,
		data: { edge: 'end', date }
	});
	expect(confirmed.status()).toBe(200);
	const read = async () =>
		(await answer(await request.get(`/api/v1/tasks/${prune.id}`, { headers }))).data;
	expect((await read()).dueStart).toBe(date);

	await request.post(`/api/v1/events/${bloom.id}/unconfirm`, { headers, data: { edge: 'end' } });
	expect((await read()).dueStart).toBe(addDays(today, 30));

	const changed = await request.patch(`/api/v1/events/${bloom.id}`, {
		headers,
		data: { title: `Late bloom ${run}` }
	});
	expect((await answer(changed)).data.title).toBe(`Late bloom ${run}`);
	const range = `from=${today}&to=${addDays(today, 40)}`;
	const listed = await answer<Row[]>(await request.get(`/api/v1/events?${range}`, { headers }));
	expect(listed.data.map(({ id }) => id)).toContain(bloom.id);
	expect((await request.delete(`/api/v1/events/${bloom.id}`, { headers })).status()).toBe(200);
	expect((await request.get(`/api/v1/events/${bloom.id}`, { headers })).status()).toBe(404);
});

test('areas, the yard, the log and soil readings are there', async ({ request }) => {
	const made = await request.post('/api/v1/areas', {
		headers,
		data: { name: `Bed ${run}`, kind: 'bed' }
	});
	expect(made.status()).toBe(201);
	const { data: bed } = await answer(made);
	const address = `/api/v1/areas/${bed.id}`;
	const patched = await request.patch(address, { headers, data: { notes: 'Shady' } });
	expect((await answer(patched)).data.notes).toBe('Shady');
	expect((await request.delete(address, { headers })).status()).toBe(200);
	expect((await answer(await request.get(address, { headers }))).data.archivedAt).not.toBeNull();
	const listed = await answer<Row[]>(await request.get('/api/v1/areas', { headers }));
	expect(listed.data.map(({ id }) => id)).not.toContain(bed.id);

	const yard = await answer(await request.get('/api/v1/yard', { headers }));
	expect(yard.data).toMatchObject({ hardinessZone: '8b' });
	// The other specs read this yard, so it is only ever refused a change here.
	const put = await request.put('/api/v1/yard', { headers, data: {} });
	expect(put.status()).toBe(422);
	expect((await answer(put)).error.fields).toHaveProperty('name');

	for (const path of ['log?limit=1', `soil-readings?from=${today}&to=${today}`]) {
		const res = await request.get(`/api/v1/${path}`, { headers });
		expect(Array.isArray((await answer(res)).data), path).toBe(true);
	}
});

// The app ships no module, so there are no programs and every id is unknown.
test('programs, runs and lines are there', async ({ request }) => {
	const listed = await request.get('/api/v1/programs', { headers });
	expect([listed.status(), await listed.json()]).toEqual([200, { data: [] }]);

	const missing = await request.get('/api/v1/programs/nope', { headers });
	expect(missing.status()).toBe(404);
	expect((await answer(missing)).error.code).toBe('not_found');

	const season = await request.get('/api/v1/programs/nope/runs/20x7', { headers });
	expect(season.status()).toBe(422);
	expect((await answer(season)).error.fields).toHaveProperty('season');

	const unsigned = await request.post('/api/v1/lines/nope/done', {
		headers: { 'content-type': 'application/json' }
	});
	expect(unsigned.status()).toBe(401);
	expect((await request.post('/api/v1/lines/nope/done', { headers })).status()).toBe(404);
	expect((await request.get('/api/v1/programs/%00/runs/2027', { headers })).status()).toBe(404);
});

test('the description is public', async ({ request }) => {
	const res = await request.get('/api/v1/openapi.json');
	expect(res.status()).toBe(200);
	expect(((await res.json()) as { openapi: string }).openapi).toBe('3.1.0');
});

test('a change has to be sent as JSON, even with no body', async ({ request }) => {
	// SvelteKit refuses what a form on another site could send, before the app sees it.
	const res = await request.post(`/api/v1/tasks/${randomUUID()}/done`, {
		headers: { authorization: headers.authorization }
	});
	expect(res.status()).toBe(403);
});

test('a key cannot reach administration', async ({ request }) => {
	const pages = ['/settings/accounts', '/settings/api-keys', '/settings/yard', '/week'];
	for (const path of pages) {
		const res = await request.get(path, { headers, maxRedirects: 0 });
		expect([302, 303], path).toContain(res.status());
		expect(res.headers()['location']).toMatch(/\/login/);
	}
	for (const path of ['accounts', 'invites', 'keys', 'api-keys']) {
		const res = await request.get(`/api/v1/${path}`, { headers });
		expect(res.status(), path).toBe(404);
		expect((await answer(res)).error.code).toBe('not_found');
	}
	const posted = await request.post('/settings/api-keys?/create', {
		headers: { ...formHeaders, authorization: headers.authorization },
		form: { name: 'e2e sneaky' },
		maxRedirects: 0
	});
	expect(posted.status()).toBe(303);
	expect(posted.headers()['location']).toMatch(/\/login/);
});

test('the key plugin answers nobody over HTTP, the owner included', async ({ browser }) => {
	const { context } = await asOwner(browser);
	const res = await context.request.post('/api/auth/api-key/create', {
		headers: { origin: 'http://localhost:4173' },
		data: { name: 'e2e sneaky' }
	});
	expect(res.status()).toBe(404);
	expect((await context.request.get('/api/auth/api-key/list')).status()).toBe(404);
	const [{ count }] = await sql`select count(*)::int from apikey where name = 'e2e sneaky'`;
	expect(count).toBe(0);
	await context.close();
});

test('a key that has used up its minute gets 429', async ({ request, browser }) => {
	const { context, page } = await asOwner(browser);
	const key = withKey(await createKey(page, 'e2e busy'));
	await context.close();

	const statuses: number[] = [];
	for (let sent = 0; sent < 300; sent += 20) {
		const batch = Array.from({ length: 20 }, () => request.get('/api/v1/yard', { headers: key }));
		statuses.push(...(await Promise.all(batch)).map((res) => res.status()));
	}
	expect(new Set(statuses)).toEqual(new Set([200]));
	const res = await request.get('/api/v1/yard', { headers: key });
	expect(res.status()).toBe(429);
	expect(res.headers()['retry-after']).toBe('60');
	expect(res.headers()['content-type']).toBe('application/json; charset=utf-8');
	expect(await answer(res)).toMatchObject({ error: { code: 'rate_limited' } });
	// The others are not held up by it.
	expect((await request.get('/api/v1/yard', { headers })).status()).toBe(200);
});

test('a key is shown once, listed without its value, and revoked', async ({ browser }) => {
	const { context, page } = await asOwner(browser);
	await page.goto('/settings');
	await page
		.getByRole('navigation', { name: 'Settings' })
		.getByRole('link', { name: 'API keys' })
		.click();
	await page.waitForLoadState('networkidle');
	await page.getByRole('button', { name: 'Create key' }).click();
	await expect(page.getByLabel('Name', { exact: true })).toHaveAccessibleDescription(
		'Enter a name for the key.'
	);

	await page.getByLabel('Name', { exact: true }).fill('e2e shown');
	await page.getByRole('button', { name: 'Create key' }).click();
	const key = await page.getByLabel('API key', { exact: true }).inputValue();
	expect(key).toMatch(/^ht_[A-Za-z]{64}$/);
	await expect(page.getByText(/will not be shown again/)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Copy key' })).toBeVisible();
	expect(page.url()).not.toContain(key);
	const row = page.getByRole('listitem').filter({ hasText: 'e2e shown' });
	await expect(row).toContainText('Never used');
	await expectAccessible(page);

	await page.reload();
	await expect(page.getByLabel('API key', { exact: true })).toHaveCount(0);
	expect(await page.content()).not.toContain(key);
	await revoke(page, 'e2e shown');
	await context.close();
});

test('keys are made and revoked without JavaScript', async ({ browser, request }) => {
	const { context, page } = await asOwner(browser, { javaScriptEnabled: false });
	await page.goto('/settings/api-keys');
	await page.getByLabel('Name', { exact: true }).fill('e2e plain');
	await page.getByRole('button', { name: 'Create key' }).click();
	const key = await page.getByLabel('API key', { exact: true }).inputValue();
	await expect(page.getByRole('button', { name: 'Copy key' })).toHaveCount(0);
	expect((await request.get('/api/v1/areas', { headers: withKey(key) })).status()).toBe(200);
	await page.goto('/settings/api-keys');
	await revoke(page, 'e2e plain');
	await expectUnauthorized(request, `Bearer ${key}`);
	await context.close();
});

test('an address with a trailing slash is sent on, and a junk key is still just refused', async ({
	request
}) => {
	const res = await request.get('/api/v1/tasks/', { headers, maxRedirects: 0 });
	expect(res.status()).toBe(308);
	await expectUnauthorized(request, `Bearer ${'x'.repeat(2000)}`);
});
