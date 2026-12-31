import { fail, redirect } from '@sveltejs/kit';
import { areaInput } from '#lib/schemas/areas.ts';
import { AppError, type Ctx } from '#lib/server/context.ts';
import { db } from '#lib/server/db/index.ts';
import { parseForm } from '#lib/server/forms.ts';
import { archiveArea, createArea, listAreas, updateArea } from '#lib/server/services/areas.ts';
import type { Actions, PageServerLoad } from './$types';

function context(locals: App.Locals): Ctx {
	if (!locals.actor) redirect(303, '/login');
	return { db, actor: locals.actor, now: new Date() };
}

function submittedId(data: FormData): string {
	const id = data.get('id');
	return typeof id === 'string' ? id : '';
}

/** Another tab may have got there first. The reloaded list then says so by itself. */
function ignoreNotFound(e: unknown) {
	if (!(e instanceof AppError && e.code === 'not_found')) throw e;
}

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
