import type { Sql } from 'postgres';
import { afterEach, expect, test, vi } from 'vitest';

/** Loads the database module afresh, as a server starting with this address would. */
function load(url: string) {
	vi.stubEnv('DATABASE_URL', url);
	vi.resetModules();
	return import('./index');
}

afterEach(() => void vi.unstubAllEnvs());

// Each is what an unencoded special character in the password does to the address.
test.each(['s3cr/et', 's3cr#et', 's3cr?et', '1234/5678', '1234#5678', '1234?5678', 's3cr%et'])(
	'a password of %s fails at load, naming the variable and not the password',
	async (password) => {
		const error = await load(`postgres://postgres:${password}@db:5432/home_turf`).then(
			() => undefined,
			(thrown: unknown) => thrown
		);

		expect(error).toBeInstanceOf(Error);
		const { message, cause } = error as Error;
		expect(message).toMatch(/^DATABASE_URL .*special character.*password/);
		expect(message).not.toContain(password);
		// A parser's own error carries the whole address, password included.
		expect(cause).toBeUndefined();
	}
);

test.each([
	'postgres://127.0.0.1:5433/home_turf',
	'postgres://postgres:0123abcdef@db:5432/home_turf',
	'postgres://postgres:s3cr%2Fet@db:5432/home_turf',
	'postgresql://user:p%40ss@db.example.com/home_turf?sslmode=require'
])('%s loads', async (url) => {
	const module = await load(url);

	expect(module.db).toBeDefined();
	// An outage fails fast: the client would otherwise wait half a minute for a connection.
	const { $client } = module.db as typeof module.db & { $client: Sql };
	expect($client.options.connect_timeout).toBe(10);
	await module.closeDb();
});
