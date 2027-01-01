import { context } from '#lib/server/route-helpers.ts';
import { getYard } from '#lib/server/services/yard.ts';
import { pick, save, search } from '#lib/server/yard-form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	return { yard: await getYard(context(locals)) };
};

export const actions: Actions = {
	search,
	pick,
	save: async (event) => (await save(event)) ?? { saved: true }
};
