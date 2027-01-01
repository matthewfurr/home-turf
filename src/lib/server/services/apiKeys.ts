/**
 * API keys. A key belongs to the household: it is an actor of its own, under its own name, and
 * outlives whoever made it. The owner makes and revokes keys; a key can do neither.
 */
import { desc, eq } from 'drizzle-orm';
import { apiKeyInput } from '../../schemas/apiKeys';
import { isStorableText } from '../../schemas/text';
import { API_KEY_REQUESTS_PER_MINUTE, createAuth, type Auth } from '../auth/core';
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

/**
 * The actor a key stands for, or null if it opens nothing. Every call spends one of the key's
 * requests for the minute; with none left it throws `rate_limited`.
 */
export async function actorFromApiKey(
	db: Db,
	rawKey: string
): Promise<Extract<Actor, { type: 'api_key' }> | null> {
	const { valid, error, key } = await authFor(db).api.verifyApiKey({ body: { key: rawKey } });
	if (error?.code === 'USAGE_EXCEEDED') {
		throw new AppError('rate_limited', 'Too many requests with this key. Try again in a minute.');
	}
	if (!valid || !key) return null;
	return { type: 'api_key', id: key.id, name: key.name ?? '' };
}
