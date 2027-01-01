/**
 * API keys. A key belongs to the household: it is an actor of its own, under its own name, and
 * outlives whoever made it. The owner makes and revokes keys; a key can do neither.
 */
import { defaultKeyHasher } from '@better-auth/api-key';
import { desc, eq } from 'drizzle-orm';
import { apiKeyInput } from '../../schemas/apiKeys';
import { isStorableText } from '../../schemas/text';
import { API_KEY_REQUESTS_PER_MINUTE, API_KEY_SHAPE, createAuth, type Auth } from '../auth/core';
import { withoutValues } from '../auth/query-errors';
import { AppError, requireOwner, type Actor, type Ctx } from '../context';
import type { Db } from '../db/index';
import { apikey } from '../db/schema';
import { checkInput } from '../forms';

const MINUTE_MS = 60_000;

const instances = new WeakMap<Db, Auth>();

/** One per database: every API request asks for it. */
function authFor(db: Db): Auth {
	let auth = instances.get(db);
	if (!auth) {
		auth = createAuth(db);
		instances.set(db, auth);
	}
	return auth;
}

/** The key's value is returned here and nowhere else: only its hash is stored. */
export async function createApiKey(
	ctx: Ctx,
	input: { name: string }
): Promise<{ id: string; name: string; key: string }> {
	requireOwner(ctx);
	// Only a user can be the owner; this tells the compiler so.
	if (ctx.actor.type !== 'user') throw new AppError('forbidden', 'Only the owner can do this.');
	const { name } = checkInput(apiKeyInput, input);

	const made = await authFor(ctx.db).api.createApiKey({
		body: {
			name,
			userId: ctx.actor.id,
			// The plugin's quota: so many requests, filled up again each minute.
			remaining: API_KEY_REQUESTS_PER_MINUTE,
			refillAmount: API_KEY_REQUESTS_PER_MINUTE,
			refillInterval: MINUTE_MS
		}
	});
	return { id: made.id, name, key: made.key };
}

/** The newest first. Neither a key nor its hash is read. */
export async function listApiKeys(
	ctx: Ctx
): Promise<Array<{ id: string; name: string; createdAt: Date; lastUsedAt: Date | null }>> {
	requireOwner(ctx);
	const rows = await ctx.db
		.select({
			id: apikey.id,
			name: apikey.name,
			createdAt: apikey.createdAt,
			lastUsedAt: apikey.lastRequest
		})
		.from(apikey)
		.orderBy(desc(apikey.createdAt), apikey.id);
	// Every key is made with a name; the column allows none.
	return rows.map((row) => ({ ...row, name: row.name ?? '' }));
}

/** Removes a key. It stops working at once. */
export async function revokeApiKey(ctx: Ctx, id: string): Promise<void> {
	requireOwner(ctx);
	const gone = new AppError('not_found', 'There is no such key.');
	if (!isStorableText(id)) throw gone;
	const revoked = await ctx.db.delete(apikey).where(eq(apikey.id, id)).returning({ id: apikey.id });
	if (revoked.length === 0) throw gone;
}

function uncheckable(): AppError {
	return new AppError('unavailable', 'API keys cannot be checked right now. Try again shortly.');
}

/**
 * The plugin calls a key invalid when it fails to check it, too: with the database down, or refusing
 * the write that counts the request. So a refusal is believed only once this has found no such key.
 */
async function confirmRefusal(db: Db, rawKey: string): Promise<void> {
	let found: { enabled: boolean | null } | undefined;
	try {
		[found] = await db
			.select({ enabled: apikey.enabled })
			.from(apikey)
			.where(eq(apikey.key, await defaultKeyHasher(rawKey)));
	} catch (error) {
		console.error('Could not check an API key:', withoutValues(error));
		throw uncheckable();
	}
	// It is there and in use, so something else went wrong.
	if (found && found.enabled !== false) throw uncheckable();
}

/**
 * The actor a key stands for, or null if it opens nothing: it is missing, malformed, unknown or
 * revoked. Every call spends one of the key's requests for the minute; with none left it throws
 * `rate_limited`, and if the key cannot be checked it throws `unavailable`.
 */
export async function actorFromApiKey(
	db: Db,
	rawKey: string
): Promise<Extract<Actor, { type: 'api_key' }> | null> {
	// Anything else a client sends stops here, before it can cost a query or fill the log.
	if (!API_KEY_SHAPE.test(rawKey)) return null;
	const { valid, error, key } = await authFor(db).api.verifyApiKey({ body: { key: rawKey } });
	if (error?.code === 'USAGE_EXCEEDED') {
		throw new AppError('rate_limited', 'Too many requests with this key. Try again in a minute.');
	}
	if (!valid || !key) {
		await confirmRefusal(db, rawKey);
		return null;
	}
	return { type: 'api_key', id: key.id, name: key.name ?? '' };
}
