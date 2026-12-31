import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { getAuth } from '../auth/auth';
import { account, session, user } from '../db/schema';
import { setupTestDb } from '../testing/db';
import { createOwner, userCount } from './accounts';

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
