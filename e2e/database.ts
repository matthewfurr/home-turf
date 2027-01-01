if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is not set');

/** The server's own database, for creating and dropping others. */
export const adminUrl = process.env.TEST_DATABASE_URL;

/** End-to-end runs have databases of their own, on the same server as the integration tests. */
export const databaseNames = {
	/** The install that most specs share. Its yard is set up before any of them reads it. */
	shared: 'home_turf_e2e',
	/** An install with no yard until `yard.spec.ts`, its only user, sets one up. */
	fresh: 'home_turf_e2e_fresh',
	/** A third install, which `acceptance.spec.ts` takes from nothing to a finished task. */
	acceptance: 'home_turf_e2e_acceptance'
};

function urlOf(name: string) {
	const url = new URL(adminUrl);
	url.pathname = `/${name}`;
	return url.href;
}

export const databaseUrls = {
	shared: urlOf(databaseNames.shared),
	fresh: urlOf(databaseNames.fresh),
	acceptance: urlOf(databaseNames.acceptance)
};
