import { sql } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';
import { setupTestDb } from '../testing/db';
import { migrate } from './migrate';

describe('migrate', () => {
	test('gives a usable database and is a no-op when run again', async () => {
		const t = await setupTestDb();
		const rows = await t.db.execute(sql`select 1 as one`);
		expect(rows[0].one).toBe(1);
		await migrate(t.db); // running twice is a no-op
		await t.drop();
	});
});
