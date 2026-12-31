if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is not set');

/** The server's own database, for creating and dropping others. */
export const adminUrl = process.env.TEST_DATABASE_URL;

/** End-to-end runs have a database of their own, on the same server as the integration tests. */
export const databaseName = 'home_turf_e2e';

const url = new URL(adminUrl);
url.pathname = `/${databaseName}`;
export const databaseUrl = url.href;
