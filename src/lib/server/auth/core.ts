import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth, type BetterAuthOptions, type BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import type { Db } from '../db/index';
import { CLIENT_ADDRESS_HEADER } from './client-address';
import { hideQueryValues } from './query-errors';
import { isSignupAllowed } from './signup-gate';

const MIN_SECRET_LENGTH = 32;
/** The one in devenv.nix. It is in the repository, so it protects nothing. */
const DEVELOPMENT_SECRET = 'development-only-secret-never-use-in-production';

/**
 * The whole Better Auth configuration, free of SvelteKit so command-line scripts can use it.
 * Services call it directly, with a transaction if they need one; pages and hooks use `getAuth`,
 * which adds the plugin that writes cookies.
 *
 * Throws if the secret or origin is missing or unsafe, so a badly configured server stops at startup.
 */
export function createAuth(db: Db, extraPlugins: BetterAuthPlugin[] = []) {
	const baseURL = process.env.ORIGIN;
	if (!baseURL) throw new Error('ORIGIN is not set');

	const secret = process.env.BETTER_AUTH_SECRET;
	if (!secret) throw new Error('BETTER_AUTH_SECRET is not set');
	if (secret.length < MIN_SECRET_LENGTH) {
		throw new Error(`BETTER_AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters long`);
	}

	if (secret === DEVELOPMENT_SECRET && new URL(baseURL).protocol === 'https:') {
		throw new Error(
			'BETTER_AUTH_SECRET is the public development secret. Set your own: openssl rand -base64 32'
		);
	}

	const adapter = drizzleAdapter(db, { provider: 'pg' });

	return betterAuth({
		appName: 'Home Turf',
		baseURL,
		secret,
		database: (options: BetterAuthOptions) => hideQueryValues(adapter(options)),
		emailAndPassword: { enabled: true },
		user: {
			additionalFields: {
				role: {
					type: ['owner', 'member'],
					required: true,
					defaultValue: 'member',
					input: false
				}
			}
		},
		// Better Auth would otherwise limit only when NODE_ENV is 'production'.
		rateLimit: { enabled: true },
		advanced: { ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] } },
		hooks: {
			// Email sign-up is the only enabled endpoint that can create a user.
			before: createAuthMiddleware((ctx) => {
				if (ctx.path === '/sign-up/email' && !isSignupAllowed()) {
					throw new APIError('FORBIDDEN', { message: 'Sign-up is closed.' });
				}
				return Promise.resolve();
			})
		},
		plugins: extraPlugins
	});
}

export type Auth = ReturnType<typeof createAuth>;
