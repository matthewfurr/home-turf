import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent }) => {
	const { settingsPages } = await parent();
	// Someone with no settings pages stays, and sees the window on its own.
	if (settingsPages.length > 0) redirect(303, resolve(settingsPages[0].route));
};
