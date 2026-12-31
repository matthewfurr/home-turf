import { eq, sql } from 'drizzle-orm';
import { newAccountSchema, type NewAccount } from '../../schemas/accounts';
import { createAuth } from '../auth/core';
import { withSignupAllowed } from '../auth/signup-gate';
import { AppError } from '../context';
import type { Db } from '../db/index';
import { session, user } from '../db/schema';
import { fieldErrors } from '../forms';

export async function userCount(db: Db): Promise<number> {
	return db.$count(user);
}

/** Creates the owner of a new install. It works once: a conflict if any account exists. */
export async function createOwner(db: Db, input: NewAccount): Promise<{ id: string }> {
	const parsed = newAccountSchema.safeParse(input);
	if (!parsed.success) {
		throw new AppError('invalid', 'Check the account details.', fieldErrors(parsed.error));
	}

	return db.transaction(async (tx) => {
		// Two setups at the same moment wait for each other here, so only the first finds no users.
		await tx.execute(sql`lock table ${user} in exclusive mode`);
		if ((await userCount(tx)) > 0) {
			throw new AppError('conflict', 'This install already has an owner.');
		}

		const { user: created } = await withSignupAllowed(() =>
			createAuth(tx).api.signUpEmail({ body: parsed.data })
		);
		await tx.update(user).set({ role: 'owner' }).where(eq(user.id, created.id));
		// Signing up also starts a session, but its cookie went nowhere. The caller signs in.
		await tx.delete(session).where(eq(session.userId, created.id));
		return { id: created.id };
	});
}
