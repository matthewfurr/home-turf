import { randomBytes } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { Actor, Ctx } from '../context';
import type { Db } from '../db/index';
import { migrate } from '../db/migrate';
import * as schema from '../db/schema';

const testOwner: Actor = { type: 'user', id: 'test-owner', name: 'Test Owner', role: 'owner' };

/** Creates a migrated, throwaway database on the server named by TEST_DATABASE_URL. */
export async function setupTestDb() {
	const adminUrl = process.env.TEST_DATABASE_URL;
	if (!adminUrl) throw new Error('TEST_DATABASE_URL is not set');

	const name = `ht_test_${randomBytes(8).toString('hex')}`;
	const url = new URL(adminUrl);
	url.pathname = `/${name}`;

	const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
	try {
		await admin`create database ${admin(name)}`;
	} catch (error) {
		await admin.end();
		throw error;
	}

	const client = postgres(url.href, { onnotice: () => {} });
	const db: Db = drizzle(client, { schema });

	let dropped: Promise<void> | undefined;
	const drop = () =>
		(dropped ??= (async () => {
			await client.end();
			await admin`drop database if exists ${admin(name)} with (force)`;
			await admin.end();
		})());

	try {
		await migrate(db);
	} catch (error) {
		await drop();
		throw error;
	}

	return {
		db,
		/** For code that reads DATABASE_URL itself. */
		url: url.href,
		ctx: (actor: Actor = testOwner, now: Date = new Date('2027-03-15T16:00:00Z')): Ctx => ({
			db,
			actor,
			now
		}),
		drop
	};
}
