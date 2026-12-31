import { AsyncLocalStorage } from 'node:async_hooks';

const gate = new AsyncLocalStorage<true>();

/**
 * Lets `fn`, and only the calls it makes, create an account. Sign-up is otherwise closed: accounts
 * come from first-run setup or an invite, never from the public endpoint.
 */
export function withSignupAllowed<T>(fn: () => Promise<T>): Promise<T> {
	return gate.run(true, fn);
}

export function isSignupAllowed(): boolean {
	return gate.getStore() === true;
}
