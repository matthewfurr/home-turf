import { fail, redirect, type Cookies } from '@sveltejs/kit';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import { signInSchema } from '#lib/schemas/accounts.ts';
import { getAuth } from '#lib/server/auth/auth.ts';
import { requestSignIn } from '#lib/server/auth/sign-in.ts';
import { db } from '#lib/server/db/index.ts';
import { parseForm } from '#lib/server/forms.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request, cookies }) => {
		const form = parseForm(signInSchema, await request.formData());
		if (!form.ok) return fail(422, { fields: form.fields, values: form.values });

		const response = await requestSignIn(getAuth(db), form.value, request.headers);
		if (response.ok) {
			copyCookies(response, cookies);
			redirect(303, '/week');
		}

		const values: Record<string, string> = { email: form.value.email };
		if (response.status === 429) {
			return fail(429, {
				fields: formError('Too many attempts. Wait a moment and try again.'),
				values
			});
		}
		if (response.status === 400 || response.status === 401) {
			// One message for both, so it does not tell whether the email has an account.
			return fail(422, {
				fields: formError('That email and password do not match an account.'),
				values
			});
		}
		throw new Error(`Sign-in failed with status ${response.status}`);
	}
};

function formError(message: string): Record<string, string> {
	return { form: message };
}

function copyCookies(response: Response, cookies: Cookies) {
	for (const header of response.headers.getSetCookie()) {
		for (const [name, attributes] of parseSetCookieHeader(header)) {
			cookies.set(name, attributes.value, {
				...toCookieOptions(attributes),
				path: attributes.path ?? '/'
			});
		}
	}
}
