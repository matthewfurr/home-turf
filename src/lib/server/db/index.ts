import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

// Read from process.env, not $env: command-line scripts import this outside SvelteKit.
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');

export type Db = PostgresJsDatabase<typeof schema>;

// Postgres notices ("relation already exists, skipping") are not worth logging.
const client = postgres(url, { onnotice: () => {} });
export const db: Db = drizzle(client, { schema });

/** Closes the pool's connections, which would otherwise keep the process running. */
export const closeDb = () => client.end({ timeout: 5 });
