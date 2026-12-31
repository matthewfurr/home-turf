import { defineConfig } from '@playwright/test';
import { databaseUrl } from './e2e/database';
import { ownerSession } from './e2e/helpers';

const origin = 'http://localhost:4173';

export default defineConfig({
	testDir: 'e2e',
	globalSetup: './e2e/global-setup.ts',
	use: { baseURL: origin },
	projects: [
		{
			// Creates the owner and saves the session every other spec uses, so it runs first.
			name: 'setup',
			testMatch: 'setup.spec.ts',
			// A project's server starts after the global setup. A top-level one would start before it,
			// and lose its database.
			webServer: [
				{ command: 'node e2e/geocoding-stub.ts', port: 4174 },
				{
					command: 'pnpm run build && pnpm run preview',
					port: 4173,
					env: {
						DATABASE_URL: databaseUrl,
						ORIGIN: origin,
						HOME_TURF_GEOCODING_URL: 'http://127.0.0.1:4174/v1/search'
					}
				}
			]
		},
		{
			// Starts signed in as the owner. A spec that signs out needs a session of its own (`signIn`).
			name: 'app',
			testIgnore: 'setup.spec.ts',
			dependencies: ['setup'],
			use: { storageState: ownerSession }
		}
	]
});
