import { fail } from '@sveltejs/kit';
import { AppError } from '#lib/server/context.ts';
import { ignoreNotFound, ownerContext, submittedId, typed } from '#lib/server/route-helpers.ts';
import { createApiKey, listApiKeys, revokeApiKey } from '#lib/server/services/apiKeys.ts';
import { getYard } from '#lib/server/services/yard.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = ownerContext(locals);
	const [keys, yard] = await Promise.all([listApiKeys(ctx), getYard(ctx)]);
	return { keys, timeZone: yard?.timeZone ?? 'UTC' };
};

export const actions: Actions = {
	create: async ({ locals, request, setHeaders }) => {
		const ctx = ownerContext(locals);
		const { name = '' } = typed(await request.formData());
		try {
			const made = await createApiKey(ctx, { name });
			// The only time the key leaves the server, so nothing on the way may keep a copy.
			setHeaders({ 'cache-control': 'no-store' });
			return { created: { name: made.name, key: made.key } };
		} catch (e) {
			if (!(e instanceof AppError && e.code === 'invalid')) throw e;
			return fail(422, { name, problem: e.fields?.name ?? e.message });
		}
	},
	revoke: async ({ locals, request }) => {
		const ctx = ownerContext(locals);
		await revokeApiKey(ctx, submittedId(await request.formData())).catch(ignoreNotFound);
	}
};
