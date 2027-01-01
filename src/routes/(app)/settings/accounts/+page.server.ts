import { fail } from '@sveltejs/kit';
import { AppError } from '#lib/server/context.ts';
import { ignoreNotFound, ownerContext, submittedId } from '#lib/server/route-helpers.ts';
import {
	createInvite,
	listInvites,
	listMembers,
	removeMember,
	revokeInvite
} from '#lib/server/services/accounts.ts';
import { getYard } from '#lib/server/services/yard.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = ownerContext(locals);
	const [members, invites, yard] = await Promise.all([
		listMembers(ctx),
		listInvites(ctx),
		getYard(ctx)
	]);
	return {
		members,
		openInvites: invites.filter((invite) => !invite.acceptedAt),
		timeZone: yard?.timeZone ?? 'UTC'
	};
};

export const actions: Actions = {
	invite: async ({ locals }) => {
		const { token } = await createInvite(ownerContext(locals));
		// The only time the token leaves the server: it is not stored, so it cannot be shown again.
		return { link: new URL(`/invite/${token}`, process.env.ORIGIN).href };
	},
	revoke: async ({ locals, request }) => {
		const ctx = ownerContext(locals);
		await revokeInvite(ctx, submittedId(await request.formData())).catch(ignoreNotFound);
	},
	remove: async ({ locals, request }) => {
		const ctx = ownerContext(locals);
		try {
			await removeMember(ctx, submittedId(await request.formData()));
		} catch (e) {
			if (e instanceof AppError && e.code === 'invalid') return fail(422, { message: e.message });
			ignoreNotFound(e);
		}
	}
};
