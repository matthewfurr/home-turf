import { fail, redirect } from '@sveltejs/kit';
import { newAccountSchema } from '#lib/schemas/accounts.ts';
import { getAuth } from '#lib/server/auth/auth.ts';
import { AppError } from '#lib/server/context.ts';
import { db } from '#lib/server/db/index.ts';
import { parseForm } from '#lib/server/forms.ts';
import { createOwner } from '#lib/server/services/accounts.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request }) => {
		const form = parseForm(newAccountSchema, await request.formData());
		if (!form.ok) return fail(422, { fields: form.fields, values: form.values });

		try {
			await createOwner(db, form.value);
		} catch (error) {
			// Someone else finished setup first.
			if (error instanceof AppError && error.code === 'conflict') redirect(303, '/login');
			throw error;
		}

		const { email, password } = form.value;
		await getAuth(db).api.signInEmail({ body: { email, password }, headers: request.headers });
		redirect(303, '/setup/yard');
	}
};
