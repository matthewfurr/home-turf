/**
 * Commands run on the server, outside SvelteKit. Configuration comes from the environment, as for
 * the app.
 */
import type postgres from 'postgres';
import { AppError } from './lib/server/context';
import { db } from './lib/server/db/index';
import { resetPassword } from './lib/server/services/accounts';

const USAGE = 'Usage: pnpm cli reset-password <email>';

async function run([command, email, ...rest]: string[]): Promise<void> {
	if (command !== 'reset-password' || !email || rest.length > 0) {
		throw new AppError('invalid', USAGE);
	}
	console.log(await resetPassword(db, email));
}

try {
	await run(process.argv.slice(2));
} catch (error) {
	if (error instanceof AppError) console.error(error.message);
	else console.error(error);
	process.exitCode = 1;
} finally {
	// An open connection would keep the process running.
	await (db as typeof db & { $client: postgres.Sql }).$client.end();
}
