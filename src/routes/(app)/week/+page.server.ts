import { context } from '#lib/server/route-helpers.ts';
import { listAreas } from '#lib/server/services/areas.ts';
import { listAnchorChoices } from '#lib/server/services/events.ts';
import { getTask } from '#lib/server/services/tasks.ts';
import { weekView } from '#lib/server/services/week.ts';
import { ifThere, toolActions } from '#lib/server/tool-actions.ts';
import { readAddress, weekHref } from './address';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, depends }) => {
	depends('app:today');
	const ctx = context(locals);
	const address = readAddress(url.searchParams);
	const areas = await listAreas(ctx, { includeArchived: true });
	// An area that is not there narrows nothing.
	const area = areas.find(({ id }) => id === address.area)?.id;
	const week = await weekView(ctx, { areaId: area });
	return {
		...week,
		areas,
		address: { ...address, area },
		saved: address.saved ? await ifThere(() => getTask(ctx, address.saved!)) : undefined,
		eventChoices: address.add ? await listAnchorChoices(ctx) : []
	};
};

/** Back to the lists as they were, with the form closed. */
export const actions: Actions = toolActions((url, { saved }) => {
	const { list, area } = readAddress(url.searchParams);
	return weekHref({ list, area, saved: saved?.id });
});
