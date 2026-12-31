import { CLIENT_ADDRESS_HEADER } from './client-address';
import type { Auth } from './core';

/**
 * Signs in through Better Auth's request handler. Its server API (`auth.api`) skips rate limiting;
 * this way the sign-in form and the HTTP endpoint count towards the same limit.
 *
 * `headers` are those of the form's request, after the server hook has set the client address. Only
 * what the session records is passed on: SvelteKit has already checked the form's origin.
 */
export function requestSignIn(
	auth: Auth,
	{ email, password }: { email: string; password: string },
	headers: Headers
): Promise<Response> {
	const forwarded = new Headers({ 'content-type': 'application/json' });
	for (const name of [CLIENT_ADDRESS_HEADER, 'user-agent']) {
		const value = headers.get(name);
		if (value) forwarded.set(name, value);
	}
	return auth.handler(
		new Request(new URL('/api/auth/sign-in/email', auth.options.baseURL), {
			method: 'POST',
			headers: forwarded,
			body: JSON.stringify({ email, password })
		})
	);
}
