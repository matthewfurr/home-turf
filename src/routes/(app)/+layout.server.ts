import { context } from '#lib/server/route-helpers.ts';
import { latestSoil } from '#lib/server/services/soil.ts';
import { getYard, yardToday } from '#lib/server/services/yard.ts';
import { patternForDate } from '#lib/shell/lawn-pattern.ts';
import { formatTemperature } from '#lib/units.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, depends }) => {
	// Loaded again when the app is looked at again: it may have been left open past midnight.
	depends('app:today');
	const ctx = context(locals);
	const { actor } = ctx;
	const yard = await getYard(ctx);
	const today = await yardToday(ctx, yard);
	const soil = await latestSoil(ctx);
	return {
		today,
		zone: yard?.hardinessZone,
		soil: soil
			? { temperature: formatTemperature(soil.meanC), date: soil.date, source: soil.source }
			: undefined,
		lawnPattern: patternForDate(today),
		user: actor.type === 'user' ? { name: actor.name } : undefined
	};
};
