import { inspect } from 'node:util';
import { DrizzleQueryError } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { hideQueryValues } from './query-errors';

test('keeps what names the failure and drops everything that can hold a value', async () => {
	// The shape postgres.js gives an error. `detail` quotes the offending row.
	const raw = Object.assign(new Error('duplicate key value violates unique constraint'), {
		code: '23505',
		table_name: 'user',
		constraint_name: 'user_email_unique',
		detail: 'Key (email)=(secret@example.com) already exists.',
		query: 'insert into "user"',
		parameters: ['secret-hash']
	});
	const adapter = hideQueryValues({
		create: () => Promise.reject(new DrizzleQueryError('insert into "user"', ['secret-hash'], raw))
	});

	const error = (await adapter.create().catch((e: unknown) => e)) as Error;

	expect(error.message).toBe('Failed query: insert into "user"');
	expect(error.cause).toEqual({
		code: '23505',
		message: 'duplicate key value violates unique constraint',
		table: 'user',
		constraint: 'user_email_unique'
	});
	expect(inspect(error, { depth: 10 })).not.toContain('secret');
});
