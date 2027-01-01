import { error, fail, redirect } from '@sveltejs/kit';
import { AppError, requireOwner, type Ctx } from '#lib/server/context.ts';
import { db } from '#lib/server/db/index.ts';
import { createApiKey, listApiKeys, revokeApiKey } from '#lib/server/services/apiKeys.ts';
import { getYard } from '#lib/server/services/yard.ts';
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

async function submitted(request: Request, name: string): Promise<string> {
	const value = (await request.formData()).get(name);
	return typeof value === 'string' ? value : '';
}

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = ownerContext(locals);
	const [keys, yard] = await Promise.all([listApiKeys(ctx), getYard(ctx)]);
	return { keys, timeZone: yard?.timeZone ?? 'UTC' };
};

export const actions: Actions = {
	create: async ({ locals, request, setHeaders }) => {
		const ctx = ownerContext(locals);
		const name = await submitted(request, 'name');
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
		try {
			await revokeApiKey(ctx, await submitted(request, 'id'));
		} catch (e) {
			// Another tab may have got there first. The reloaded list then says so by itself.
			if (!(e instanceof AppError && e.code === 'not_found')) throw e;
		}
	}
};
