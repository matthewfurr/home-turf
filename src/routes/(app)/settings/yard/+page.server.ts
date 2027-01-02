import { fail } from '@sveltejs/kit';
import { AppError } from '#lib/server/context.ts';
import { context, ownerContext, typed } from '#lib/server/route-helpers.ts';
import { agroStatus, saveAgroKey } from '#lib/server/services/agromonitoring.ts';
import { getYard } from '#lib/server/services/yard.ts';
import { pick, save, search } from '#lib/server/yard-form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const ctx = context(locals);
	const owner = ctx.actor.type === 'user' && ctx.actor.role === 'owner';
	return {
		yard: await getYard(ctx),
		// Only the owner is shown the key's section. The key itself never leaves the server.
		agro: owner ? await agroStatus(ctx) : undefined
	};
};

export const actions: Actions = {
	search,
	pick,
	save: async (event) => (await save(event)) ?? { saved: true },
	agro: async ({ locals, request }) => {
		const ctx = ownerContext(locals);
		const data = await request.formData().catch(() => new FormData());
		if (data.has('remove')) return void (await saveAgroKey(ctx, null));
		const { key = '' } = typed(data);
		// The field is empty when a key is set, so saving it untouched must not remove that key.
		if (!key.trim()) return fail(422, { agroProblem: 'Type the key first.' });
		try {
			return { agroSaved: await saveAgroKey(ctx, key) };
		} catch (e) {
			if (!(e instanceof AppError && e.code === 'invalid')) throw e;
			return fail(422, { agroProblem: e.message });
		}
	}
};
