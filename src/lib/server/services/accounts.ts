import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { and, asc, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { INVITE_DAYS, newAccountSchema, type NewAccount } from '../../schemas/accounts';
import { isStorableText } from '../../schemas/text';
import { createAuth } from '../auth/core';
import { withSignupAllowed } from '../auth/signup-gate';
import { AppError, requireOwner, type Ctx } from '../context';
import type { Db } from '../db/index';
import { invite, session, user } from '../db/schema';
import { fieldErrors } from '../forms';

const INVITE_LIFETIME_MS = INVITE_DAYS * 86_400_000;

function parseNewAccount(input: NewAccount): NewAccount {
	const parsed = newAccountSchema.safeParse(input);
	if (!parsed.success) {
		throw new AppError('invalid', 'Check the account details.', fieldErrors(parsed.error));
	}
	return parsed.data;
}

export async function userCount(db: Db): Promise<number> {
	return db.$count(user);
}

/** Whether anyone has an account yet. Cheaper than counting them. */
export async function anyUser(db: Db): Promise<boolean> {
	const [row] = await db.execute<{ found: boolean }>(
		sql`select exists (select 1 from ${user}) as found`
	);
	return row.found;
}

/** Creates the owner of a new install. It works once: a conflict if any account exists. */
export async function createOwner(db: Db, input: NewAccount): Promise<{ id: string }> {
	const account = parseNewAccount(input);

	return db.transaction(async (tx) => {
		// Two setups at the same moment wait for each other here, so only the first finds no users.
		await tx.execute(sql`lock table ${user} in exclusive mode`);
		if ((await userCount(tx)) > 0) {
			throw new AppError('conflict', 'This install already has an owner.');
		}

		const { user: created } = await withSignupAllowed(() =>
			createAuth(tx).api.signUpEmail({ body: account })
		);
		await tx.update(user).set({ role: 'owner' }).where(eq(user.id, created.id));
		// Signing up also starts a session, but its cookie went nowhere. The caller signs in.
		await tx.delete(session).where(eq(session.userId, created.id));
		return { id: created.id };
	});
}

/** Only a hash of an invite token is stored, so reading the database gives nobody a way in. */
function hashToken(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

/** The invite a token opens: one that has not been used, revoked or expired. */
function openInvite(token: string, now: Date) {
	return and(
		eq(invite.tokenHash, hashToken(token)),
		isNull(invite.acceptedAt),
		gt(invite.expiresAt, now)
	);
}

function inviteNotFound(): AppError {
	return new AppError('not_found', 'This invite link is no longer valid.');
}

/** The token is returned here and nowhere else. */
export async function createInvite(
	ctx: Ctx
): Promise<{ id: string; token: string; expiresAt: Date }> {
	requireOwner(ctx);
	// Only a user can be the owner; this tells the compiler so.
	if (ctx.actor.type !== 'user') throw new AppError('forbidden', 'Only the owner can do this.');

	const id = randomUUID();
	const token = randomBytes(32).toString('base64url');
	const expiresAt = new Date(ctx.now.getTime() + INVITE_LIFETIME_MS);
	await ctx.db
		.insert(invite)
		.values({ id, tokenHash: hashToken(token), createdBy: ctx.actor.id, expiresAt });
	return { id, token, expiresAt };
}

/** Invites that have not expired, used or not, the newest first. */
export async function listInvites(
	ctx: Ctx
): Promise<Array<{ id: string; expiresAt: Date; acceptedAt: Date | null }>> {
	requireOwner(ctx);
	return ctx.db
		.select({ id: invite.id, expiresAt: invite.expiresAt, acceptedAt: invite.acceptedAt })
		.from(invite)
		.where(gt(invite.expiresAt, ctx.now))
		.orderBy(desc(invite.expiresAt), invite.id);
}

/** Withdraws an invite that has not been used. */
export async function revokeInvite(ctx: Ctx, id: string): Promise<void> {
	requireOwner(ctx);
	const gone = new AppError('not_found', 'That invite is no longer open.');
	if (!isStorableText(id)) throw gone;
	const revoked = await ctx.db
		.delete(invite)
		.where(and(eq(invite.id, id), isNull(invite.acceptedAt)))
		.returning({ id: invite.id });
	if (revoked.length === 0) throw gone;
}

/** Whether a token can still be accepted. It does not say why one cannot. */
export async function findOpenInvite(db: Db, token: string, now: Date): Promise<boolean> {
	return (await db.$count(invite, openInvite(token, now))) > 0;
}

/** Creates a member from an invite. The invite works once. */
export async function acceptInvite(
	db: Db,
	token: string,
	input: NewAccount,
	now: Date
): Promise<{ id: string }> {
	const account = parseNewAccount(input);

	return db.transaction(async (tx) => {
		// A second accept of the same token waits here, then finds the invite used.
		const [open] = await tx
			.select({ id: invite.id })
			.from(invite)
			.where(openInvite(token, now))
			.for('update');
		if (!open) throw inviteNotFound();

		// Two invites accepted with one email wait for each other here, so the second sees the first.
		const email = account.email.toLowerCase();
		await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${email}))`);
		if ((await tx.$count(user, eq(user.email, email))) > 0) {
			const message = 'An account already uses that email address.';
			throw new AppError('conflict', message, { email: message });
		}

		const { user: created } = await withSignupAllowed(() =>
			createAuth(tx).api.signUpEmail({ body: account })
		);
		await tx
			.update(invite)
			.set({ acceptedAt: now, acceptedBy: created.id })
			.where(eq(invite.id, open.id));
		// As in createOwner: the caller signs the new member in.
		await tx.delete(session).where(eq(session.userId, created.id));
		return { id: created.id };
	});
}

/** Everyone with an account, the owner first. Members do not see each other's emails. */
export async function listMembers(
	ctx: Ctx
): Promise<Array<{ id: string; name: string; email: string; role: 'owner' | 'member' }>> {
	requireOwner(ctx);
	return ctx.db
		.select({ id: user.id, name: user.name, email: user.email, role: user.role })
		.from(user)
		.orderBy(desc(sql`${user.role} = 'owner'`), asc(user.name), asc(user.email));
}

/** Deletes a member's account. Their sessions and credentials go with it. */
export async function removeMember(ctx: Ctx, userId: string): Promise<void> {
	requireOwner(ctx);
	if (ctx.actor.type === 'user' && ctx.actor.id === userId) {
		throw new AppError('invalid', 'You cannot remove your own account.');
	}
	const noMember = new AppError('not_found', 'There is no such member.');
	if (!isStorableText(userId)) throw noMember;
	// The session and account tables cascade from the user row.
	const removed = await ctx.db
		.delete(user)
		.where(and(eq(user.id, userId), eq(user.role, 'member')))
		.returning({ id: user.id });
	if (removed.length === 0) throw noMember;
}

/** Gives an account a new random password and signs it out everywhere. */
export async function resetPassword(db: Db, email: string): Promise<string> {
	return db.transaction(async (tx) => {
		const { internalAdapter, password } = await createAuth(tx).$context;
		const found = await internalAdapter.findUserByEmail(email.trim().toLowerCase(), {
			includeAccounts: true
		});
		if (!found) throw new AppError('not_found', 'No account uses that email address.');
		// updatePassword changes nothing without one, and would not say so.
		if (!found.accounts.some((a) => a.providerId === 'credential')) {
			throw new AppError('not_found', 'That account has no password to reset.');
		}

		const next = randomBytes(18).toString('base64url');
		await internalAdapter.updatePassword(found.user.id, await password.hash(next));
		await internalAdapter.deleteUserSessions(found.user.id);
		return next;
	});
}
