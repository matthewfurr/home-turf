import { afterAll, beforeAll, expect, test } from 'vitest';
import { createOwner } from '../services/accounts';
import { setupTestDb } from '../testing/db';
import { getAuth } from './auth';
import { CLIENT_ADDRESS_HEADER, setClientAddress } from './client-address';
import { requestSignIn } from './sign-in';

const sam = { name: 'Sam', email: 'sam@example.com', password: 'correct horse' };
const wrong = { email: sam.email, password: 'wrong password' };

let t: Awaited<ReturnType<typeof setupTestDb>>;
beforeAll(async () => {
	t = await setupTestDb();
	await createOwner(t.db, sam);
});
afterAll(() => t.drop());

/** A request's headers after the server hook, for a client that sent `inbound`. */
function headersFrom(getClientAddress: () => string, inbound: Record<string, string> = {}) {
	const headers = new Headers(inbound);
	setClientAddress(headers, getClientAddress);
	return headers;
}

/** Signs in with the wrong password four times: one more than is allowed in ten seconds. */
async function guessFourTimes(headers: (attempt: number) => Headers) {
	const statuses: number[] = [];
	for (let attempt = 1; attempt <= 4; attempt++) {
		statuses.push((await requestSignIn(getAuth(t.db), wrong, headers(attempt))).status);
	}
	return statuses;
}

test('repeated guesses are refused, for that client only', async () => {
	const guesser = headersFrom(() => '203.0.113.1');
	expect(await guessFourTimes(() => guesser)).toEqual([401, 401, 401, 429]);

	// The right password does not get through either, and neither does the HTTP endpoint.
	expect((await requestSignIn(getAuth(t.db), sam, guesser)).status).toBe(429);
	const endpoint = await getAuth(t.db).handler(
		new Request(`${process.env.ORIGIN}/api/auth/sign-in/email`, {
			method: 'POST',
			headers: { ...Object.fromEntries(guesser), 'content-type': 'application/json' },
			body: JSON.stringify(wrong)
		})
	);
	expect(endpoint.status).toBe(429);

	const other = await requestSignIn(
		getAuth(t.db),
		sam,
		headersFrom(() => '203.0.113.2')
	);
	expect(other.status).toBe(200);
	expect(other.headers.getSetCookie().join()).toContain('session_token=');
});

test('a client cannot pick its own bucket', async () => {
	const statuses = await guessFourTimes((attempt) =>
		headersFrom(() => '203.0.113.3', {
			[CLIENT_ADDRESS_HEADER]: `198.51.100.${attempt}`,
			'x-forwarded-for': `198.51.100.${attempt}`
		})
	);
	expect(statuses).toEqual([401, 401, 401, 429]);
});

test('clients with no known address share one bucket', async () => {
	const unknown = () => {
		throw new Error('Could not determine clientAddress');
	};
	const statuses = await guessFourTimes((attempt) =>
		headersFrom(unknown, { [CLIENT_ADDRESS_HEADER]: `198.51.100.${attempt}` })
	);
	expect(statuses).toEqual([401, 401, 401, 429]);
});
