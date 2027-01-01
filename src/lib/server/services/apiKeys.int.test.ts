import { inspect } from 'node:util';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { fail } from '../api/respond';
import { CLIENT_ADDRESS_HEADER } from '../auth/client-address';
import { createAuth } from '../auth/core';
import type { Actor } from '../context';
import * as schema from '../db/schema';
import { apikey, session, user } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { acceptInvite, createInvite, createOwner, removeMember } from './accounts';
import { actorFromApiKey, createApiKey, listApiKeys, revokeApiKey } from './apiKeys';

const sam = { name: 'Sam', email: 'sam@example.com', password: 'correct horse' };
const jo = { name: 'Jo', email: 'jo@example.com', password: 'correct horse' };

let t: Awaited<ReturnType<typeof setupTestDb>>;
let owner: Extract<Actor, { type: 'user' }>;
let member: Extract<Actor, { type: 'user' }>;

beforeAll(async () => {
	t = await setupTestDb();
	const { id } = await createOwner(t.db, sam);
	owner = { type: 'user', id, name: sam.name, role: 'owner' };
	const { token } = await createInvite(t.ctx(owner));
	const joined = await acceptInvite(t.db, token, jo, t.ctx(owner).now);
	member = { type: 'user', id: joined.id, name: jo.name, role: 'member' };
});
afterAll(() => t.drop());
afterEach(() => vi.restoreAllMocks());

const make = (name = 'Home Assistant') => createApiKey(t.ctx(owner), { name });
const row = async (id: string) => (await t.db.select().from(apikey).where(eq(apikey.id, id)))[0];

describe('API keys', () => {
	test('a key names its own actor until it is revoked', async () => {
		const k = await make();
		expect(await actorFromApiKey(t.db, k.key)).toEqual({
			type: 'api_key',
			id: k.id,
			name: 'Home Assistant'
		});
		expect(await actorFromApiKey(t.db, 'nonsense')).toBeNull();
		expect(await actorFromApiKey(t.db, '')).toBeNull();
		await revokeApiKey(t.ctx(owner), k.id);
		expect(await actorFromApiKey(t.db, k.key)).toBeNull();
		await expect(revokeApiKey(t.ctx(owner), k.id)).rejects.toMatchObject({ code: 'not_found' });
	});

	test('a key is recognisable, and does not expire', async () => {
		const k = await make();
		expect(k.key).toMatch(/^ht_[A-Za-z]{64}$/);
		expect((await row(k.id)).expiresAt).toBeNull();
	});

	test('members and keys cannot manage keys', async () => {
		const k = await make();
		const keyActor = (await actorFromApiKey(t.db, k.key))!;
		for (const actor of [member, keyActor, { type: 'system' } as Actor]) {
			const ctx = t.ctx(actor);
			await expect(createApiKey(ctx, { name: 'Another' })).rejects.toMatchObject({
				code: 'forbidden'
			});
			await expect(listApiKeys(ctx)).rejects.toMatchObject({ code: 'forbidden' });
			await expect(revokeApiKey(ctx, k.id)).rejects.toMatchObject({ code: 'forbidden' });
		}
		expect(await actorFromApiKey(t.db, k.key)).not.toBeNull();
	});

	test('a name is 1 to 60 characters, with no NUL', async () => {
		for (const name of ['', '   ', 'x'.repeat(61), 'a\0b']) {
			await expect(make(name), JSON.stringify(name)).rejects.toMatchObject({
				code: 'invalid',
				fields: { name: expect.any(String) as unknown }
			});
		}
		expect((await make(` ${'x'.repeat(60)} `)).name).toBe('x'.repeat(60));
		expect((await make('y')).name).toBe('y');
		await expect(revokeApiKey(t.ctx(owner), 'a\0b')).rejects.toMatchObject({ code: 'not_found' });
	});

	test('the key value is not stored or listed', async () => {
		await t.db.delete(apikey);
		const k = await make('Script');
		const stored = await row(k.id);
		expect(stored.key).not.toContain(k.key);
		expect(stored.start).toBeNull();
		expect(JSON.stringify(stored)).not.toContain(k.key);

		const listed = await listApiKeys(t.ctx(owner));
		expect(listed).toEqual([
			{ id: k.id, name: 'Script', createdAt: expect.any(Date) as unknown, lastUsedAt: null }
		]);
		expect(JSON.stringify(listed)).not.toContain(stored.key);

		await actorFromApiKey(t.db, k.key);
		expect((await listApiKeys(t.ctx(owner)))[0].lastUsedAt).toBeInstanceOf(Date);
	});

	test('a key never makes a session', async () => {
		const k = await make();
		const before = await t.db.select().from(session);
		const auth = createAuth(t.db);
		const ways: Record<string, string>[] = [
			{ authorization: `Bearer ${k.key}` },
			{ 'x-api-key': k.key },
			{ cookie: `better-auth.session_token=${k.key}` }
		];
		for (const headers of ways) {
			expect(await auth.api.getSession({ headers: new Headers(headers) })).toBeNull();
		}
		expect(await t.db.select().from(session)).toEqual(before);
	});

	test("removing a member leaves the household's keys working", async () => {
		const k = await make();
		// Even one tied to that member, which only the database can make.
		await t.db.update(apikey).set({ referenceId: member.id }).where(eq(apikey.id, k.id));
		await removeMember(t.ctx(owner), member.id);
		expect(await t.db.select().from(user).where(eq(user.id, member.id))).toEqual([]);
		expect(await actorFromApiKey(t.db, k.key)).toMatchObject({ id: k.id });
	});

	test('a key is allowed 300 requests a minute, steady polling included', async () => {
		const k = await make();
		const use = () => actorFromApiKey(t.db, k.key);
		for (let i = 0; i < 300; i++) await use();
		await expect(use()).rejects.toMatchObject({ code: 'rate_limited' });

		// A minute after the window opened, however recently the key was last used.
		await t.db
			.update(apikey)
			.set({ lastRefillAt: new Date(Date.now() - 61_000), createdAt: new Date(0) })
			.where(eq(apikey.id, k.id));
		expect(await use()).toMatchObject({ id: k.id });
		expect((await row(k.id)).remaining).toBe(299);
	}, 30_000);

	test('nothing that is logged names a key or its hash', async () => {
		const k = await make();
		const hashed = (await row(k.id)).key;
		const lines: string[] = [];
		for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
			vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
				lines.push(inspect(args, { depth: 10 }));
			});
		}
		await revokeApiKey(t.ctx(owner), k.id);
		await actorFromApiKey(t.db, k.key);
		// The plugin does log a refused key, so there is something to look in.
		expect(lines).not.toEqual([]);
		expect(lines.join('\n')).not.toContain(k.key);
		expect(lines.join('\n')).not.toContain(hashed);
	});

	test('the plugin endpoints are closed to requests, the owner included', async () => {
		const auth = createAuth(t.db);
		const origin = process.env.ORIGIN!;
		const signedIn = await auth.handler(
			new Request(`${origin}/api/auth/sign-in/email`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', [CLIENT_ADDRESS_HEADER]: '192.0.2.9' },
				body: JSON.stringify({ email: sam.email, password: sam.password })
			})
		);
		const cookie = signedIn.headers
			.getSetCookie()
			.map((c) => c.split(';')[0])
			.join('; ');
		expect(signedIn.status).toBe(200);
		const k = await make();
		const count = await t.db.$count(apikey);

		const calls: Array<[string, string, unknown?]> = [
			['POST', '/api-key/create', { name: 'Sneaky' }],
			['GET', '/api-key/list'],
			['GET', `/api-key/get?id=${k.id}`],
			['POST', '/api-key/update', { keyId: k.id, name: 'Renamed' }],
			['POST', '/api-key/delete', { keyId: k.id }],
			['POST', '/api-key/verify', { key: k.key }],
			['POST', '/api-key/delete-all-expired-api-keys']
		];
		for (const [method, path, body] of calls) {
			const res = await auth.handler(
				new Request(`${origin}/api/auth${path}`, {
					method,
					headers: {
						cookie,
						origin,
						'content-type': 'application/json',
						[CLIENT_ADDRESS_HEADER]: '192.0.2.10'
					},
					body: body ? JSON.stringify(body) : undefined
				})
			);
			expect(res.status, path).toBe(404);
		}
		expect(await t.db.$count(apikey)).toBe(count);
		expect(await actorFromApiKey(t.db, k.key)).toMatchObject({ name: 'Home Assistant' });
	});

	/** A key of the right shape that was never made. */
	const unknownKey = `ht_${'a'.repeat(64)}`;

	function collectLog(): string[] {
		const lines: string[] = [];
		for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
			vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
				lines.push(inspect(args, { depth: 10 }));
			});
		}
		return lines;
	}

	/** A database nothing is listening for. */
	const unreachable = () =>
		drizzle(postgres('postgres://127.0.0.1:1/none', { connect_timeout: 2 }), { schema });

	test('when the database cannot be reached, a key is not called dead', async () => {
		const k = await make();
		const lines = collectLog();
		const error: unknown = await actorFromApiKey(unreachable(), k.key).catch((e: unknown) => e);
		expect(error).toMatchObject({ name: 'AppError', code: 'unavailable' });
		const res = fail(error);
		expect(res.status).toBe(503);
		expect(res.headers.get('www-authenticate')).toBeNull();
		expect(lines.join('\n')).not.toContain(k.key);
		expect(lines.join('\n')).not.toContain((await row(k.id)).key);
	});

	test('a key that is there but cannot be marked as used is not called dead', async () => {
		const k = await make();
		collectLog();
		await t.db.execute(sql`
			create function refuse_write() returns trigger language plpgsql
			as $$ begin raise exception 'read only'; end $$`);
		await t.db.execute(
			sql`create trigger refuse before update on apikey for each row execute function refuse_write()`
		);
		try {
			await expect(actorFromApiKey(t.db, k.key)).rejects.toMatchObject({ code: 'unavailable' });
			// An unknown key is still only that.
			expect(await actorFromApiKey(t.db, unknownKey)).toBeNull();
		} finally {
			await t.db.execute(sql`drop function refuse_write cascade`);
		}
		expect(await actorFromApiKey(t.db, k.key)).toMatchObject({ id: k.id });
	});

	test('a value that cannot be a key is refused without being looked up or logged', async () => {
		const k = await make();
		const lines = collectLog();
		const junk = [
			'nonsense',
			'ht_nonsense',
			`xx_${'a'.repeat(64)}`,
			`ht_${'a'.repeat(63)}`,
			`ht_${'a'.repeat(65)}`,
			`ht_${'a'.repeat(63)}1`,
			`${k.key} `
		];
		// A lookup would fail here, and the plugin would log that it had.
		const nowhere = unreachable();
		for (const value of junk) expect(await actorFromApiKey(nowhere, value), value).toBeNull();
		expect(lines).toEqual([]);
	});
});
