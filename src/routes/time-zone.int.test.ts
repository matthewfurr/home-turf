import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { saveYard } from '#lib/server/services/yard.ts';
import { setupTestDb } from '#lib/server/testing/db.ts';
import { patternForDate } from '#lib/shell/lawn-pattern.ts';

// Still 14 March in Honolulu, already the 15th in UTC.
const now = new Date('2027-03-15T05:00:00Z');

let t: Awaited<ReturnType<typeof setupTestDb>>;

beforeAll(async () => {
	t = await setupTestDb();
	vi.stubEnv('DATABASE_URL', t.url);
	vi.useFakeTimers({ toFake: ['Date'], now });
});
afterAll(async () => {
	vi.useRealTimers();
	await (await import('#lib/server/db/index.ts')).closeDb();
	vi.unstubAllEnvs();
	await t.drop();
});

/** Loads a page's data as the owner. The loads here read nothing else from the event. */
function run<T>(load: (event: never) => T): T {
	return load({ locals: { actor: t.ctx().actor } } as never);
}

test("the sign-in page and the accounts page go by the yard's time zone, once there is one", async () => {
	const signIn = await import('./(auth)/+layout.server');
	const accounts = await import('./(app)/settings/accounts/+page.server');

	expect(await run(signIn.load)).toEqual({ lawnPattern: patternForDate('2027-03-15') });
	expect(await run(accounts.load)).toMatchObject({ timeZone: 'UTC' });

	await saveYard(t.ctx(), {
		name: 'Home',
		placeName: 'Honolulu, Hawaii',
		latitude: 21.31,
		longitude: -157.86,
		timeZone: 'Pacific/Honolulu',
		hardinessZone: '12b',
		lastSpringFrost: '01-01',
		firstFallFrost: '12-31'
	});
	expect(patternForDate('2027-03-14')).not.toBe(patternForDate('2027-03-15'));
	expect(await run(signIn.load)).toEqual({ lawnPattern: patternForDate('2027-03-14') });
	expect(await run(accounts.load)).toMatchObject({ timeZone: 'Pacific/Honolulu' });
});
