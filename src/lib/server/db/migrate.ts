import { migrate as runMigrations } from 'drizzle-orm/postgres-js/migrator';
import type { Db } from './index';

/** Applies pending migrations from `drizzle/`, relative to the working directory. */
export async function migrate(db: Db): Promise<void> {
	await runMigrations(db, { migrationsFolder: 'drizzle' });
}
