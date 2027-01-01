import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { getAuth } from '../auth/auth';
import { CLIENT_ADDRESS_HEADER } from '../auth/client-address';
import { createAuth } from '../auth/core';
import type { Actor } from '../context';
import { account, invite, session, user } from '../db/schema';
import { setupTestDb } from '../testing/db';
import {
	acceptInvite,
	anyUser,
	createInvite,
	createOwner,
	findOpenInvite,
	listInvites,
	listMembers,
	removeMember,
	resetPassword,
	revokeInvite,
	userCount
} from './accounts';

type TestDb = Awaited<ReturnType<typeof setupTestDb>>;

const sam = { name: 'Sam', email: 'sam@example.com', password: 'correct horse' };

describe('createOwner', () => {
	let t: TestDb;
	beforeAll(async () => {
		t = await setupTestDb();
	});
	afterAll(() => t.drop());

	test('first account becomes the owner', async () => {
		expect(await userCount(t.db)).toBe(0);
		const { id } = await createOwner(t.db, sam);
		const [u] = await t.db.select().from(user).where(eq(user.id, id));
		expect(u).toMatchObject({ role: 'owner', name: 'Sam', email: 'sam@example.com' });
		expect(await userCount(t.db)).toBe(1);
	});

	test('stores a hash, not the password, and leaves nobody signed in', async () => {
		const [stored] = await t.db.select().from(account);
		expect(stored.providerId).toBe('credential');
		expect(stored.password).toBeTruthy();
		expect(stored.password).not.toContain(sam.password);
		expect(await t.db.select().from(session)).toEqual([]);
	});

	test('a second owner cannot be created', async () => {
		await expect(
			createOwner(t.db, { name: 'X', email: 'x@example.com', password: 'correct horse' })
		).rejects.toMatchObject({ code: 'conflict' });
		expect(await userCount(t.db)).toBe(1);
	});

	test('the public sign-up endpoint is closed', async () => {
		const res = await getAuth(t.db).handler(
			new Request('http://localhost/api/auth/sign-up/email', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ name: 'Eve', email: 'eve@example.com', password: 'correct horse' })
			})
		);
		expect(res.status).toBe(403);
		expect(await userCount(t.db)).toBe(1);
	});
});

describe('createOwner on an empty install', () => {
	let t: TestDb;
	beforeAll(async () => {
		t = await setupTestDb();
	});
	afterAll(() => t.drop());

	test('a short password is rejected', async () => {
		await expect(createOwner(t.db, { ...sam, password: 'short' })).rejects.toMatchObject({
			code: 'invalid',
			fields: { password: 'Use at least 8 characters.' }
		});
		expect(await userCount(t.db)).toBe(0);
	});

	test('two setups at once make one owner', async () => {
		const results = await Promise.allSettled([
			createOwner(t.db, sam),
			createOwner(t.db, { ...sam, email: 'eve@example.com' })
		]);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(results.find((r) => r.status === 'rejected')?.reason).toMatchObject({
			code: 'conflict'
		});
		expect(await userCount(t.db)).toBe(1);
	});
});

describe('household members', () => {
	let t: TestDb;
	let owner: Actor & { type: 'user' };
	const jo = { name: 'Jo', email: 'jo@example.com', password: 'correct horse' };
	const apiKey: Actor = { type: 'api_key', id: 'key-1', name: 'Script' };
	const asOwner = () => t.ctx(owner);
	const now = () => t.ctx().now;
	const WEEK = 7 * 86_400_000;

	beforeAll(async () => {
		t = await setupTestDb();
		expect(await anyUser(t.db)).toBe(false);
		const { id } = await createOwner(t.db, sam);
		owner = { type: 'user', id, name: sam.name, role: 'owner' };
		expect(await anyUser(t.db)).toBe(true);
	});
	afterAll(() => t.drop());

	async function join(email: string, name = 'Kit') {
		const inv = await createInvite(asOwner());
		const { id } = await acceptInvite(t.db, inv.token, { ...jo, name, email }, now());
		return { type: 'user', id, name, role: 'member' } as const;
	}

	/** A new signed-in session, as the headers that carry it. */
	async function signInAs(email: string, password: string) {
		const { headers } = await createAuth(t.db).api.signInEmail({
			body: { email, password },
			headers: { [CLIENT_ADDRESS_HEADER]: '192.0.2.1' },
			returnHeaders: true
		});
		const cookie = headers
			.getSetCookie()
			.map((c) => c.split(';')[0])
			.join('; ');
		return new Headers({ cookie });
	}

	const sessionOf = (headers: Headers) => createAuth(t.db).api.getSession({ headers });

	test('an invite creates a member', async () => {
		const inv = await createInvite(asOwner());
		const { id } = await acceptInvite(t.db, inv.token, jo, now());
		expect((await listMembers(asOwner())).find((m) => m.id === id)?.role).toBe('member');
		expect(await t.db.select().from(session).where(eq(session.userId, id))).toEqual([]);
		const [row] = await t.db.select().from(invite).where(eq(invite.id, inv.id));
		expect(row).toMatchObject({ createdBy: owner.id, acceptedBy: id, acceptedAt: now() });
	});

	test('only a hash of the token is stored, and no list shows either', async () => {
		const inv = await createInvite(asOwner());
		expect(Buffer.from(inv.token, 'base64url')).toHaveLength(32);
		expect(inv.expiresAt).toEqual(new Date(now().getTime() + WEEK));
		const [row] = await t.db.select().from(invite).where(eq(invite.id, inv.id));
		const hash = createHash('sha256').update(inv.token).digest('hex');
		expect(row.tokenHash).toBe(hash);
		expect(JSON.stringify(row)).not.toContain(inv.token);

		const listed = await listInvites(asOwner());
		for (const item of listed) {
			expect(Object.keys(item).sort()).toEqual(['acceptedAt', 'expiresAt', 'id']);
		}
		expect((await listMembers(asOwner())).map((m) => Object.keys(m).sort())).toEqual(
			Array(2).fill(['email', 'id', 'name', 'role'])
		);
		// The hash is not the token: presenting it gets nowhere.
		expect(await findOpenInvite(t.db, hash, now())).toBe(false);
		expect(await findOpenInvite(t.db, inv.token, now())).toBe(true);
	});

	test('an invite works once', async () => {
		const inv = await createInvite(asOwner());
		await acceptInvite(t.db, inv.token, { ...jo, email: 'once@example.com' }, now());
		await expect(
			acceptInvite(t.db, inv.token, { ...jo, email: 'twice@example.com' }, now())
		).rejects.toMatchObject({ code: 'not_found' });
		expect(await findOpenInvite(t.db, inv.token, now())).toBe(false);
	});

	test('two accepts of one token at once make one account', async () => {
		const inv = await createInvite(asOwner());
		const before = await userCount(t.db);
		const results = await Promise.allSettled([
			acceptInvite(t.db, inv.token, { ...jo, email: 'first@example.com' }, now()),
			acceptInvite(t.db, inv.token, { ...jo, email: 'second@example.com' }, now())
		]);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(results.find((r) => r.status === 'rejected')?.reason).toMatchObject({
			code: 'not_found'
		});
		expect(await userCount(t.db)).toBe(before + 1);
	});

	test('an invite expires after 7 days', async () => {
		const inv = await createInvite(asOwner());
		const later = new Date(now().getTime() + WEEK + 1000);
		await expect(
			acceptInvite(t.db, inv.token, { ...jo, email: 'late@example.com' }, later)
		).rejects.toMatchObject({ code: 'not_found' });
		expect(await findOpenInvite(t.db, inv.token, later)).toBe(false);
		expect((await listInvites(t.ctx(owner, later))).map((i) => i.id)).not.toContain(inv.id);
	});

	test('a revoked or unknown token is not found', async () => {
		const inv = await createInvite(asOwner());
		await revokeInvite(asOwner(), inv.id);
		expect((await listInvites(asOwner())).map((i) => i.id)).not.toContain(inv.id);
		for (const token of [inv.token, 'no-such-token']) {
			expect(await findOpenInvite(t.db, token, now())).toBe(false);
			await expect(
				acceptInvite(t.db, token, { ...jo, email: 'gone@example.com' }, now())
			).rejects.toMatchObject({ code: 'not_found' });
		}
		await expect(revokeInvite(asOwner(), inv.id)).rejects.toMatchObject({ code: 'not_found' });
	});

	test('a taken email or a bad password leaves the invite open', async () => {
		const inv = await createInvite(asOwner());
		await expect(
			acceptInvite(t.db, inv.token, { ...jo, email: 'JO@example.com' }, now())
		).rejects.toMatchObject({
			code: 'conflict',
			fields: { email: 'An account already uses that email address.' }
		});
		await expect(
			acceptInvite(t.db, inv.token, { ...jo, password: 'short' }, now())
		).rejects.toMatchObject({ code: 'invalid' });
		expect(await findOpenInvite(t.db, inv.token, now())).toBe(true);
	});

	test('two invites accepted at once with one email make one account and one conflict', async () => {
		const invites = [await createInvite(asOwner()), await createInvite(asOwner())];
		const before = await userCount(t.db);
		const results = await Promise.allSettled(
			invites.map((inv) =>
				acceptInvite(t.db, inv.token, { ...jo, email: 'same@example.com' }, now())
			)
		);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(results.find((r) => r.status === 'rejected')?.reason).toMatchObject({
			code: 'conflict',
			fields: { email: 'An account already uses that email address.' }
		});
		expect(await userCount(t.db)).toBe(before + 1);
	});

	test('members and API keys cannot manage accounts', async () => {
		const member = await join('member@example.com');
		const inv = await createInvite(asOwner());
		const before = await userCount(t.db);
		for (const actor of [member, apiKey]) {
			const ctx = t.ctx(actor);
			for (const attempt of [
				createInvite(ctx),
				listInvites(ctx),
				listMembers(ctx),
				revokeInvite(ctx, inv.id),
				removeMember(ctx, owner.id)
			]) {
				await expect(attempt).rejects.toMatchObject({ code: 'forbidden' });
			}
		}
		expect(await userCount(t.db)).toBe(before);
		expect(await findOpenInvite(t.db, inv.token, now())).toBe(true);
	});

	test('the owner cannot remove themselves', async () => {
		await expect(removeMember(asOwner(), owner.id)).rejects.toMatchObject({ code: 'invalid' });
		await expect(removeMember(asOwner(), 'nobody')).rejects.toMatchObject({ code: 'not_found' });
	});

	test('removing a member ends their session and deletes their account', async () => {
		const member = await join('leaver@example.com');
		const headers = await signInAs('leaver@example.com', jo.password);
		expect((await sessionOf(headers))?.user.id).toBe(member.id);

		await removeMember(asOwner(), member.id);

		expect(await sessionOf(headers)).toBeNull();
		expect(await t.db.select().from(session).where(eq(session.userId, member.id))).toEqual([]);
		expect(await t.db.select().from(account).where(eq(account.userId, member.id))).toEqual([]);
		expect((await listMembers(asOwner())).map((m) => m.id)).not.toContain(member.id);
		// The record that the invite was used stays, without pointing at a user who is gone.
		expect(await t.db.select().from(invite).where(eq(invite.acceptedBy, member.id))).toEqual([]);
	});

	test.each([
		['a member', jo.email, jo.password],
		['the owner', sam.email, sam.password]
	])('reset gives %s a working password and ends sessions', async (_who, email, old) => {
		const headers = await signInAs(email, old);
		const [{ id }] = await t.db.select().from(user).where(eq(user.email, email));

		const pw = await resetPassword(t.db, ` ${email.toUpperCase()} `);

		expect(pw.length).toBeGreaterThanOrEqual(16);
		expect(await sessionOf(headers)).toBeNull();
		expect(await t.db.select().from(session).where(eq(session.userId, id))).toEqual([]);
		await expect(signInAs(email, old)).rejects.toMatchObject({ status: 'UNAUTHORIZED' });
		expect((await sessionOf(await signInAs(email, pw)))?.user.id).toBe(id);
		const [stored] = await t.db.select().from(account).where(eq(account.userId, id));
		expect(stored.password).not.toContain(pw);
	});

	test('reset refuses an account that has no password, and leaves its sessions alone', async () => {
		const member = await join('nopassword@example.com');
		const headers = await signInAs('nopassword@example.com', jo.password);
		await t.db.delete(account).where(eq(account.userId, member.id));

		await expect(resetPassword(t.db, 'nopassword@example.com')).rejects.toMatchObject({
			code: 'not_found',
			message: 'That account has no password to reset.'
		});

		expect((await sessionOf(headers))?.user.id).toBe(member.id);
	});

	test('reset for an unknown email fails', async () => {
		await expect(resetPassword(t.db, 'nobody@example.com')).rejects.toMatchObject({
			code: 'not_found'
		});
	});
});
