import { redirect } from '@sveltejs/kit';
import { pick, save, search } from '#lib/server/yard-form.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	search,
	pick,
	save: async (event) => (await save(event)) ?? redirect(303, '/week')
};
