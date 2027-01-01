import { fail } from '@sveltejs/kit';
import { areaInput } from '#lib/schemas/areas.ts';
import { parseForm } from '#lib/server/forms.ts';
import { context, ignoreNotFound, submittedId } from '#lib/server/route-helpers.ts';
import { archiveArea, createArea, listAreas, updateArea } from '#lib/server/services/areas.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	return { areas: await listAreas(context(locals)) };
};

export const actions: Actions = {
	create: async ({ locals, request }) => {
		const ctx = context(locals);
		const form = parseForm(areaInput, await request.formData());
		if (!form.ok) return fail(422, { id: '', fields: form.fields, values: form.values });
		await createArea(ctx, form.value);
	},
	update: async ({ locals, request }) => {
		const ctx = context(locals);
		const data = await request.formData();
		const id = submittedId(data);
		const form = parseForm(areaInput, data);
		if (!form.ok) return fail(422, { id, fields: form.fields, values: form.values });
		await updateArea(ctx, id, form.value).catch(ignoreNotFound);
	},
	archive: async ({ locals, request }) => {
		const ctx = context(locals);
		await archiveArea(ctx, submittedId(await request.formData())).catch(ignoreNotFound);
	}
};
