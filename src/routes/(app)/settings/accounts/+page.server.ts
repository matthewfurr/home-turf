import { error, fail, redirect } from '@sveltejs/kit';
import { AppError, requireOwner, type Ctx } from '#lib/server/context.ts';
import { db } from '#lib/server/db/index.ts';
import {
	createInvite,
	listInvites,
	listMembers,
	removeMember,
	revokeInvite
} from '#lib/server/services/accounts.ts';
import type { Actions, PageServerLoad } from './$types';

/** What the services need, after turning everyone but the owner away with a 403. */
function ownerContext(locals: App.Locals): Ctx {
	if (!locals.actor) redirect(303, '/login');
	const ctx: Ctx = { db, actor: locals.actor, now: new Date() };
	try {
		requireOwner(ctx);
	} catch (e) {
		if (e instanceof AppError) error(403, e.message);
		throw e;
	}
	return ctx;
}

async function submittedId(request: Request): Promise<string> {
	const id = (await request.formData()).get('id');
	return typeof id === 'string' ? id : '';
}

/** Another tab may have got there first. The reloaded list then says so by itself. */
function ignoreNotFound(e: unknown) {
	if (!(e instanceof AppError && e.code === 'not_found')) throw e;
}

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = ownerContext(locals);
	const [members, invites] = await Promise.all([listMembers(ctx), listInvites(ctx)]);
	return { members, openInvites: invites.filter((invite) => !invite.acceptedAt) };
};

export const actions: Actions = {
	invite: async ({ locals }) => {
		const { token } = await createInvite(ownerContext(locals));
		// The only time the token leaves the server: it is not stored, so it cannot be shown again.
		return { link: new URL(`/invite/${token}`, process.env.ORIGIN).href };
	},
	revoke: async ({ locals, request }) => {
		const ctx = ownerContext(locals);
		await revokeInvite(ctx, await submittedId(request)).catch(ignoreNotFound);
	},
	remove: async ({ locals, request }) => {
		const ctx = ownerContext(locals);
		try {
			await removeMember(ctx, await submittedId(request));
		} catch (e) {
			if (e instanceof AppError && e.code === 'invalid') return fail(422, { message: e.message });
			ignoreNotFound(e);
		}
	}
};
