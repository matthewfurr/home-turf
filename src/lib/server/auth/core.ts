import { apiKey } from '@better-auth/api-key';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { betterAuth, type BetterAuthOptions, type BetterAuthPlugin } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { MAX_KEY_NAME } from '../../schemas/apiKeys';
import type { Db } from '../db/index';
import { CLIENT_ADDRESS_HEADER } from './client-address';
import { hideQueryValues } from './query-errors';
import { isSignupAllowed } from './signup-gate';

const MIN_SECRET_LENGTH = 32;
/** The one in devenv.nix. It is in the repository, so it protects nothing. */
const DEVELOPMENT_SECRET = 'development-only-secret-never-use-in-production';

/** Every API key starts with this, so that one can be told apart from other secrets. */
export const API_KEY_PREFIX = 'ht_';
/** How many characters follow the prefix. The plugin takes them from a-z and A-Z. */
const API_KEY_LENGTH = 64;
export const API_KEY_SHAPE = new RegExp(`^${API_KEY_PREFIX}[A-Za-z]{${API_KEY_LENGTH}}$`);
export const API_KEY_REQUESTS_PER_MINUTE = 300;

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
				// The key plugin's own endpoints would let any signed-in member make and revoke keys.
				// The app's services call them without a request; a request of any kind is turned away.
				if (ctx.path.startsWith('/api-key/') && (ctx.request || ctx.headers)) {
					throw new APIError('NOT_FOUND');
				}
				return Promise.resolve();
			})
		},
		plugins: [
			apiKey({
				defaultPrefix: API_KEY_PREFIX,
				defaultKeyLength: API_KEY_LENGTH,
				requireName: true,
				maximumNameLength: MAX_KEY_NAME,
				// Only a hash is stored, and none of the key's own characters beside it.
				disableKeyHashing: false,
				startingCharactersConfig: { shouldStore: false },
				// A key is never a way to a browser session.
				enableSessionForAPIKeys: false,
				keyExpiration: { defaultExpiresIn: null, disableCustomExpiresTime: true },
				// Off: it counts until a key has been idle for the whole window, so steady polling
				// would be refused. `createApiKey` gives each key a quota refilled every minute instead.
				rateLimit: { enabled: false }
			}),
			...extraPlugins
		]
	});
}

export type Auth = ReturnType<typeof createAuth>;
