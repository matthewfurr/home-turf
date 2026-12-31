import { fail, redirect } from '@sveltejs/kit';
import { isAPIError } from 'better-auth/api';
import { signInSchema } from '#lib/schemas/accounts.ts';
import { getAuth } from '#lib/server/auth/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { parseForm } from '#lib/server/forms.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request }) => {
		const form = parseForm(signInSchema, await request.formData());
		if (!form.ok) return fail(422, { fields: form.fields, values: form.values });

		try {
			await getAuth(db).api.signInEmail({ body: form.value, headers: request.headers });
		} catch (error) {
			if (!isAPIError(error) || error.statusCode >= 500) throw error;
			// One message for every refusal, so it does not tell whether the email has an account.
			const fields: Record<string, string> = {
				form: 'That email and password do not match an account.'
			};
			const values: Record<string, string> = { email: form.value.email };
			return fail(422, { fields, values });
		}
		redirect(303, '/week');
	}
};
