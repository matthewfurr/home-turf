import { defineConfig } from '@playwright/test';
import { databaseUrls } from './e2e/database';
import { ownerSession } from './e2e/helpers';

const origin = 'http://localhost:4173';
const freshOrigin = 'http://localhost:4175';

// The Open-Meteo stub answers place searches and forecasts, so no test reaches the internet.
const appEnv = (databaseUrl: string, appOrigin: string) => ({
	DATABASE_URL: databaseUrl,
	ORIGIN: appOrigin,
	HOME_TURF_GEOCODING_URL: 'http://127.0.0.1:4174/v1/search',
	HOME_TURF_FORECAST_URL: 'http://127.0.0.1:4174/v1/forecast'
});

export default defineConfig({
	testDir: 'e2e',
	globalSetup: './e2e/global-setup.ts',
	// The trace and screenshot of a failed test land in test-results/, which CI uploads.
	use: { baseURL: origin, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
	projects: [
		{
			// Creates the owner and the yard, and saves the session the `app` specs use, so it runs first.
			name: 'setup',
			testMatch: 'setup.spec.ts',
			// A project's server starts after the global setup. A top-level one would start before it,
			// and lose its database.
			webServer: [
				{ command: 'node e2e/geocoding-stub.ts', port: 4174 },
				{
					command: 'pnpm run build && pnpm run preview',
					port: 4173,
					timeout: 180_000, // The build counts against it, and the default is a minute.
					env: appEnv(databaseUrls.shared, origin)
				}
			]
		},
		{
			// Starts signed in as the owner. A spec that signs out needs a session of its own (`signIn`).
			// The yard is shared: no spec here may change it.
			name: 'app',
			testIgnore: ['setup.spec.ts', 'yard.spec.ts'],
			dependencies: ['setup'],
			use: { storageState: ownerSession }
		},
		{
			// The yard step again, the other ways through it, so on a second install of its own.
			name: 'fresh-install',
			testMatch: 'yard.spec.ts',
			dependencies: ['setup'], // Whose server does the build that this one serves.
			use: { baseURL: freshOrigin },
			webServer: {
				// Vite refuses a second preview of one project unless told that it is meant.
				command: 'pnpm run preview --port 4175 --strictPort --bypass-lock',
				port: 4175,
				env: appEnv(databaseUrls.fresh, freshOrigin)
			}
		}
	]
});
