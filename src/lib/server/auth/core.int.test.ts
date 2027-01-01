import { inspect } from 'node:util';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { user } from '../db/schema';
import { createOwner } from '../services/accounts';
import { setupTestDb } from '../testing/db';
import { CLIENT_ADDRESS_HEADER } from './client-address';
import { createAuth, type Auth } from './core';
import { isSignupAllowed, withSignupAllowed } from './signup-gate';

const sam = { name: 'Sam', email: 'sam@example.com', password: 'correct horse' };

let t: Awaited<ReturnType<typeof setupTestDb>>;
beforeAll(async () => {
	t = await setupTestDb();
	await createOwner(t.db, sam);
});
afterAll(() => t.drop());
afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

let clients = 0;

/** Posts as a new client each time, so these tests do not meet the rate limit. */
function post(auth: Auth, path: string, body: unknown) {
	return auth.handler(
		new Request(`${process.env.ORIGIN}/api/auth${path}`, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				[CLIENT_ADDRESS_HEADER]: `192.0.2.${++clients}`
			},
			body: JSON.stringify(body)
		})
	);
}

/** The cookies a response sets, as the browser would send them back. */
function cookieHeader(res: Response) {
	return res.headers
		.getSetCookie()
		.map((c) => c.split(';')[0])
		.join('; ');
}

describe('configuration', () => {
	test.each([
		['BETTER_AUTH_SECRET', undefined, 'BETTER_AUTH_SECRET is not set'],
		['BETTER_AUTH_SECRET', 'too short', 'BETTER_AUTH_SECRET must be at least 32 characters'],
		['ORIGIN', undefined, 'ORIGIN is not set']
	])('refuses to start when %s is %s', (name, value, message) => {
		vi.stubEnv(name, value);
		expect(() => createAuth(t.db)).toThrow(message);
	});

	const developmentSecret = 'development-only-secret-never-use-in-production';

	test('refuses the public development secret on an https origin', () => {
		vi.stubEnv('BETTER_AUTH_SECRET', developmentSecret);
		vi.stubEnv('ORIGIN', 'https://turf.example.com');
		expect(() => createAuth(t.db)).toThrow('BETTER_AUTH_SECRET is the public development secret');
	});

	test('allows the development secret on an http origin', () => {
		vi.stubEnv('BETTER_AUTH_SECRET', developmentSecret);
		vi.stubEnv('ORIGIN', 'http://localhost:5173');
		expect(() => createAuth(t.db)).not.toThrow();
	});
});

describe('session cookies', () => {
	test.each([
		['https://turf.example.com', true],
		['http://localhost:5173', false]
	])('for %s are HttpOnly, SameSite=Lax and Secure: %s', async (origin, secure) => {
		vi.stubEnv('ORIGIN', origin);
		vi.stubEnv('BETTER_AUTH_SECRET', 'a-secret-of-this-test-only-0123456789');
		const res = await post(createAuth(t.db), '/sign-in/email', sam);
		expect(res.status).toBe(200);
		const cookie = res.headers.getSetCookie().find((c) => c.includes('session_token='));
		expect(cookie).toMatch(/; HttpOnly/i);
		expect(cookie).toMatch(/; SameSite=Lax/i);
		expect(/; Secure/i.test(cookie ?? '')).toBe(secure);
	});
});

describe('sign-up', () => {
	test('is open only to work done inside the gate', async () => {
		expect(isSignupAllowed()).toBe(false);
		const inside = withSignupAllowed(async () => {
			await Promise.resolve();
			return isSignupAllowed();
		});
		expect(isSignupAllowed()).toBe(false);
		expect(await inside).toBe(true);
	});

	test('cannot set the role', async () => {
		const body = { name: 'Eve', email: 'eve@example.com', password: 'correct horse' };
		const res = await withSignupAllowed(() =>
			post(createAuth(t.db), '/sign-up/email', { ...body, role: 'owner' })
		);
		expect(res.status).toBe(200);
		const { user: created } = (await res.json()) as { user: { role: string } };
		expect(created.role).toBe('member');
	});

	test('a signed-in member cannot raise their own role', async () => {
		const auth = createAuth(t.db);
		const signIn = await post(auth, '/sign-in/email', {
			email: 'eve@example.com',
			password: 'correct horse'
		});
		const res = await auth.handler(
			new Request(`${process.env.ORIGIN}/api/auth/update-user`, {
				method: 'POST',
				headers: {
					'content-type': 'application/json',
					origin: process.env.ORIGIN ?? '',
					cookie: cookieHeader(signIn)
				},
				body: JSON.stringify({ role: 'owner' })
			})
		);
		expect(res.status).toBe(400);
		const roles = await t.db.select({ email: user.email, role: user.role }).from(user);
		expect(roles).toContainEqual({ email: 'eve@example.com', role: 'member' });
	});

	test('no social provider can create an account', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const before = await t.db.$count(user);
		const res = await post(createAuth(t.db), '/sign-in/social', {
			provider: 'google',
			idToken: { token: 'forged' }
		});
		expect(res.status).toBe(404);
		expect(await t.db.$count(user)).toBe(before);
	});
});

describe('an account', () => {
	// With its owner gone, an install would open setup to the next visitor.
	test('cannot be deleted or given another email over HTTP, by its owner either', async () => {
		const auth = createAuth(t.db);
		const cookie = cookieHeader(await post(auth, '/sign-in/email', sam));
		const before = await t.db.select().from(user);
		expect(before).toContainEqual(expect.objectContaining({ email: sam.email, role: 'owner' }));

		const asOwner = (path: string, body: unknown) =>
			auth.handler(
				new Request(`${process.env.ORIGIN}/api/auth${path}`, {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						origin: process.env.ORIGIN ?? '',
						cookie
					},
					body: JSON.stringify(body)
				})
			);
		const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
		expect(session?.user.email).toBe(sam.email);

		const deletion = await asOwner('/delete-user', { password: sam.password });
		const change = await asOwner('/change-email', { newEmail: 'new@example.com' });
		expect([deletion.status, change.status]).toEqual([404, 400]);
		expect(await t.db.select().from(user)).toEqual(before);
	});
});

describe('sign-in', () => {
	test('answers a wrong password and an unknown email alike, and logs neither', async () => {
		const logged = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const auth = createAuth(t.db);
		const wrong = await post(auth, '/sign-in/email', { ...sam, password: 'wrong password' });
		const unknown = await post(auth, '/sign-in/email', { ...sam, email: 'nobody@example.com' });
		expect([wrong.status, unknown.status]).toEqual([401, 401]);
		expect(await wrong.json()).toEqual(await unknown.json());
		const output = JSON.stringify(logged.mock.calls);
		expect(output).not.toContain('wrong password');
		expect(output).not.toContain('correct horse');
	});
});

test('a failing database puts no session token or password hash in the log', async () => {
	const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
	const auth = createAuth(t.db);
	const signIn = await post(auth, '/sign-in/email', sam);
	const cookie = cookieHeader(signIn);
	const { token } = (await signIn.json()) as { token: string };
	expect(cookie).toContain(token);

	await t.db.execute(sql`alter table session rename to session_gone`);
	await t.db.execute(sql`alter table account rename column password to password_gone`);
	try {
		const headers = new Headers({ cookie });
		const failures = [
			await auth.handler(new Request(`${process.env.ORIGIN}/api/auth/get-session`, { headers })),
			await auth.api.getSession({ headers }).catch((error: unknown) => error),
			await withSignupAllowed(() =>
				auth.api.signUpEmail({ body: { ...sam, email: 'new@example.com' } })
			).catch((error: unknown) => error)
		];
		const output = inspect([logged.mock.calls, failures], { depth: 10 });
		expect(output).toContain('Failed query');
		expect(output).not.toContain(token);
		expect(output).not.toContain('params');
	} finally {
		await t.db.execute(sql`alter table session_gone rename to session`);
		await t.db.execute(sql`alter table account rename column password_gone to password`);
	}
});
