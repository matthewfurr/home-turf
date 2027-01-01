import { inspect } from 'node:util';
import { DrizzleQueryError } from 'drizzle-orm';
import { expect, test } from 'vitest';
import { hideQueryValues } from './query-errors';

/** The error Better Auth's adapter would give for a query that Postgres refused with `raw`. */
async function hidden(raw: Error): Promise<Error> {
	const adapter = hideQueryValues({
		create: () => Promise.reject(new DrizzleQueryError('insert into "user"', ['secret-hash'], raw))
	});
	return (await adapter.create().catch((e: unknown) => e)) as Error;
}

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

	const error = await hidden(raw);

	expect(error.message).toBe('Failed query: insert into "user"');
	// An Error, because SvelteKit's handler prints any other cause as "[object Object]".
	expect(error.cause).toBeInstanceOf(Error);
	expect(error.cause).toMatchObject({
		message:
			'duplicate key value violates unique constraint (code 23505, table user, constraint user_email_unique)',
		code: '23505',
		table: 'user',
		constraint: 'user_email_unique'
	});
	expect(inspect(error, { depth: 10 })).not.toContain('secret');
});

test('drops the message of a data error, which quotes the value', async () => {
	const raw = Object.assign(new Error('invalid input syntax for type integer: "secret"'), {
		code: '22P02'
	});

	const error = await hidden(raw);

	expect((error.cause as Error).message).toBe('Postgres refused a value (code 22P02)');
	expect(inspect(error, { depth: 10 })).not.toContain('secret');
});
