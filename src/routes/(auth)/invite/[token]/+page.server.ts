import { fail, redirect } from '@sveltejs/kit';
import { newAccountSchema } from '#lib/schemas/accounts.ts';
import { getAuth } from '#lib/server/auth/auth.ts';
import { AppError } from '#lib/server/context.ts';
import { db } from '#lib/server/db/index.ts';
import { parseForm } from '#lib/server/forms.ts';
import { acceptInvite, findOpenInvite } from '#lib/server/services/accounts.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, setHeaders }) => {
	// The address is the way in, so it is not passed to other sites. Not 'no-referrer', which makes
	// browsers post the form with `Origin: null`, and SvelteKit refuses that.
	setHeaders({ 'referrer-policy': 'same-origin' });
	return { open: await findOpenInvite(db, params.token, new Date()) };
};

export const actions: Actions = {
	default: async ({ request, params }) => {
		const form = parseForm(newAccountSchema, await request.formData());
		if (!form.ok) return fail(422, { closed: false, fields: form.fields, values: form.values });

		const { name, email, password } = form.value;
		try {
			await acceptInvite(db, params.token, form.value, new Date());
		} catch (error) {
			if (!(error instanceof AppError)) throw error;
			const values: Record<string, string> = { name, email };
			const fields: Record<string, string> = error.fields ?? {};
			// Used, expired, revoked and unknown links all get this one answer.
			if (error.code === 'not_found') return fail(404, { closed: true, fields, values });
			if (error.code === 'conflict') {
				return fail(422, { closed: false, fields, values });
			}
			throw error;
		}

		await getAuth(db).api.signInEmail({ body: { email, password }, headers: request.headers });
		redirect(303, '/week');
	}
};
