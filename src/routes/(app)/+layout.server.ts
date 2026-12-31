import { redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { getYard, yardToday } from '#lib/server/services/yard.ts';
import { patternForDate } from '#lib/shell/lawn-pattern.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals }) => {
	const { actor } = locals;
	if (!actor) redirect(303, '/login');
	const ctx = { db, actor, now: new Date() };
	const [today, yard] = await Promise.all([yardToday(ctx), getYard(ctx)]);
	return {
		today,
		zone: yard?.hardinessZone,
		lawnPattern: patternForDate(today),
		user: actor.type === 'user' ? { name: actor.name } : undefined
	};
};
