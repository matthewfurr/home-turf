import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

// Read from process.env, not $env: command-line scripts import this outside SvelteKit.
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
if (!isDatabaseAddress(url)) {
	// The address and the parser's error stay out of this: both hold the password.
	throw new Error(
		'DATABASE_URL cannot be read. A special character in the password, such as / # ? or %, ' +
			'must be percent-encoded. With Docker Compose, use a POSTGRES_PASSWORD of letters and digits only.'
	);
}

/** The clients do not all complain about a bad address: some take part of the password as the host. */
function isDatabaseAddress(address: string): boolean {
	try {
		const { username, password } = new URL(address);
		decodeURIComponent(password);
		// An unencoded / # or ? after digits reads as a port, and leaves the "@" further along.
		return !address.includes('@') || username !== '' || password !== '';
	} catch {
		return false;
	}
}

export type Db = PostgresJsDatabase<typeof schema>;

const client = postgres(url, {
	connect_timeout: 10, // Seconds: with the database away, a request fails instead of hanging.
	// Notices ("relation already exists, skipping") are not worth logging.
	onnotice: () => {}
});
export const db: Db = drizzle(client, { schema });

/** Closes the pool's connections, which would otherwise keep the process running. */
export const closeDb = () => client.end({ timeout: 5 });
