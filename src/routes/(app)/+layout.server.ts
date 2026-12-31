import { redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { getYard, yardToday } from '#lib/server/services/yard.ts';
import { patternForDate } from '#lib/shell/lawn-pattern.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, depends }) => {
	// Loaded again when the app is looked at again: it may have been left open past midnight.
	depends('app:today');
	const { actor } = locals;
	if (!actor) redirect(303, '/login');
	const ctx = { db, actor, now: new Date() };
	const yard = await getYard(ctx);
	const today = await yardToday(ctx, yard);
	return {
		today,
		zone: yard?.hardinessZone,
		lawnPattern: patternForDate(today),
		user: actor.type === 'user' ? { name: actor.name } : undefined
	};
};
