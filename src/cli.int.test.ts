import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createAuth } from './lib/server/auth/core';
import { session } from './lib/server/db/schema';
import { createOwner } from './lib/server/services/accounts';
import { setupTestDb } from './lib/server/testing/db';

// Run from source in a plain process, so anything that needs SvelteKit fails here.
const sam = { name: 'Sam', email: 'sam@example.com', password: 'correct horse' };

let t: Awaited<ReturnType<typeof setupTestDb>>;
let env: NodeJS.ProcessEnv;
beforeAll(async () => {
	t = await setupTestDb();
	await createOwner(t.db, sam);
	const [{ name }] = await t.db.execute<{ name: string }>(sql`select current_database() as name`);
	const url = new URL(process.env.TEST_DATABASE_URL!);
	url.pathname = `/${name}`;
	env = { ...process.env, DATABASE_URL: url.href };
});
afterAll(() => t.drop());

function cli(...args: string[]) {
	return promisify(execFile)('node_modules/.bin/tsx', ['src/cli.ts', ...args], { env });
}

test('reset-password prints only the new password, which signs in', async () => {
	await createAuth(t.db).api.signInEmail({ body: sam });

	const { stdout, stderr } = await cli('reset-password', sam.email);

	expect(stderr).toBe('');
	expect(stdout).toMatch(/^[\w-]{16,}\n$/);
	expect(await t.db.select().from(session)).toEqual([]);
	const signedIn = await createAuth(t.db).api.signInEmail({
		body: { email: sam.email, password: stdout.trim() }
	});
	expect(signedIn.user.email).toBe(sam.email);
});

test.each([
	[['reset-password', 'nobody@example.com'], 'No account uses that email address.\n'],
	[['reset-password'], 'Usage: pnpm cli reset-password <email>\n'],
	[[], 'Usage: pnpm cli reset-password <email>\n']
])('%j fails with a plain message', async (args, message) => {
	await expect(cli(...args)).rejects.toMatchObject({ code: 1, stdout: '', stderr: message });
});
