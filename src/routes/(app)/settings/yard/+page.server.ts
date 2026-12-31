import { redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { getYard } from '#lib/server/services/yard.ts';
import { pick, save, search } from '#lib/server/yard-form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.actor) redirect(303, '/login');
	return { yard: await getYard({ db, actor: locals.actor, now: new Date() }) };
};

export const actions: Actions = {
	search,
	pick,
	save: async (event) => (await save(event)) ?? { saved: true }
};
