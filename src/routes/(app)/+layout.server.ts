import { todayInZone } from '#lib/dates.ts';
import { patternForDate } from '#lib/shell/lawn-pattern.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals }) => {
	// UTC until there is a yard profile to take the time zone from.
	const today = todayInZone(new Date(), 'UTC');
	return {
		today,
		lawnPattern: patternForDate(today),
		user: locals.actor?.type === 'user' ? { name: locals.actor.name } : undefined
	};
};
