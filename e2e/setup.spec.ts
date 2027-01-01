import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Cookie, type Page } from '@playwright/test';
import { completeYard, owner, ownerSession, signIn } from './helpers';

// These share one new install and run in order: the first creates its owner.
test.describe.configure({ mode: 'serial' });

// What a browser sends with a plain form post.
const formHeaders = { origin: 'http://localhost:4173', accept: 'text/html' };

const eve = { name: 'Eve', email: 'eve@example.com', password: 'correct horse' };

/** The session that finishing setup starts. */
let setupCookies: Cookie[];

async function submitSignIn(page: Page, email: string, password: string) {
	await page.goto('/login');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
}

async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
}

test('a new install opens on setup, which signs the owner in', async ({ page, request }) => {
	// The API does not send a script to the setup page.
	const api = await request.get('/api/v1/tasks', { maxRedirects: 0 });
	expect(api.status()).toBe(401);
	expect(await api.json()).toMatchObject({ error: { code: 'unauthorized' } });
	for (const path of ['/', '/week', '/login']) {
		await page.goto(path);
		await expect(page).toHaveURL(/\/setup$/);
	}
	await expectAccessible(page);

	await page.getByLabel('Name').fill(owner.name);
	await page.getByLabel('Email').fill('not an email');
	await page.getByLabel('Password').fill('short');
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page.getByLabel('Email')).toHaveAccessibleDescription(/Enter an email address/);
	await expect(page.getByLabel('Password')).toHaveAccessibleDescription(
		/Use at least 8 characters/
	);
	await expect(page.getByLabel('Name')).toHaveValue(owner.name);
	await expectAccessible(page);

	await page.getByLabel('Email').fill(owner.email);
	await page.getByLabel('Password').fill(owner.password);
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page).toHaveURL(/\/setup\/yard$/);

	// Until the yard is set up, that is the only page there is.
	for (const path of ['/week', '/settings', '/settings/accounts', '/login', '/setup']) {
		await page.goto(path);
		await expect(page).toHaveURL(/\/setup\/yard$/);
	}
	await expectAccessible(page);
	await page.getByRole('button', { name: 'Save yard' }).click();
	await expect(page.getByText('Enter a name for your yard.')).toBeVisible();
	await expect(page.getByText('Search for your town and pick it from the list.')).toBeVisible();
	await expectAccessible(page);

	// Enter in the search box searches. It does not save.
	await page.getByLabel('Town or ZIP code').fill('Columbia');
	await page.getByLabel('Town or ZIP code').press('Enter');
	await expect(page.getByText('Location data based on GeoNames')).toBeVisible();
	await expectAccessible(page);

	await completeYard(page);
	await expect(page.getByRole('heading', { name: 'This week' })).toBeVisible();
	await expect(page.getByRole('banner').getByText('Zone 8b')).toBeVisible();
	await page.goto('/setup/yard');
	await expect(page).toHaveURL(/\/week$/);
	await page.goto('/login');
	await expect(page).toHaveURL(/\/week$/);
	setupCookies = await page.context().cookies();
});

test('signing out closes the app, and signing in opens it again', async ({ page }) => {
	await page.context().addCookies(setupCookies);
	await page.goto('/week');
	await page.getByRole('button', { name: owner.name }).click();
	await page.getByRole('menuitem', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login$/);
	expect(await page.context().cookies()).toEqual([]);

	// The old session is over on the server too, not only forgotten by the browser.
	await page.context().addCookies(setupCookies);
	await page.goto('/week');
	await expect(page).toHaveURL(/\/login$/);
	await expectAccessible(page);

	await signIn(page);
	const [cookie] = await page.context().cookies();
	expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
	await page.context().storageState({ path: ownerSession });
});

for (const { visitor, storageState, destination } of [
	{ visitor: 'signed-out', storageState: undefined, destination: '/login' },
	{ visitor: 'signed-in', storageState: ownerSession, destination: '/week' }
]) {
	test(`setup is closed to a ${visitor} visitor once there is an owner`, async ({ browser }) => {
		const context = await browser.newContext({ storageState });
		const responses = [
			await context.request.get('/setup', { maxRedirects: 0 }),
			await context.request.post('/setup', { form: eve, headers: formHeaders, maxRedirects: 0 })
		];
		for (const res of responses) {
			expect(res.status()).toBe(303);
			expect(res.headers().location).toBe(destination);
		}
		await context.close();
	});
}

test('signed-out requests to the app go to sign-in', async ({ request }) => {
	const responses = [
		await request.get('/', { maxRedirects: 0 }),
		await request.get('/home', { maxRedirects: 0 }),
		await request.get('/week', { maxRedirects: 0 }),
		await request.post('/week', { form: { a: '1' }, headers: formHeaders, maxRedirects: 0 }),
		await request.post('/week?/save', { form: { a: '1' }, headers: formHeaders, maxRedirects: 0 }),
		await request.post('/logout', { form: {}, headers: formHeaders, maxRedirects: 0 }),
		// The yard step sits with the sign-in pages, but is not open like them.
		await request.get('/setup/yard', { maxRedirects: 0 }),
		await request.post('/setup/yard?/save', { form: {}, headers: formHeaders, maxRedirects: 0 })
	];
	for (const res of responses) {
		expect(res.status(), res.url()).toBe(303);
		expect(res.headers().location, res.url()).toBe('/login');
	}
	// Client-side navigation asks for data, and is told to go to sign-in in the body.
	const data = await request.get('/week/__data.json');
	expect(await data.json()).toMatchObject({ type: 'redirect', location: '/login' });
});

test('refused sign-ins do not tell whether the email has an account', async ({ page }) => {
	const messages: string[] = [];
	for (const [email, password] of [
		[eve.email, eve.password],
		[owner.email, 'wrong password']
	]) {
		await submitSignIn(page, email, password);
		messages.push(await page.getByRole('alert').innerText());
		await expect(page.getByLabel('Email')).toHaveValue(email);
	}
	expect(messages).toEqual(Array(2).fill('That email and password do not match an account.'));
});

test('repeated sign-ins are refused for a while, then work, with no JavaScript', async ({
	browser
}) => {
	test.setTimeout(60_000); // Ten seconds of this are spent waiting for the limit to lift.
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();

	const tooMany = page.getByText('Too many attempts. Wait a moment and try again.');
	await expect(async () => {
		await submitSignIn(page, owner.email, 'wrong password');
		await expect(tooMany).toBeVisible({ timeout: 500 });
	}).toPass({ intervals: [0], timeout: 9_000 });

	// The endpoint behind the form shares its limit, and a client cannot pose as someone else.
	const endpoint = await context.request.post('/api/auth/sign-in/email', {
		data: { email: owner.email, password: 'wrong password' },
		headers: {
			origin: formHeaders.origin,
			'x-home-turf-client-address': '198.51.100.1',
			'x-forwarded-for': '198.51.100.1'
		}
	});
	expect(endpoint.status()).toBe(429);

	// This uses up the sign-in budget: the limit allows three attempts in ten seconds, and the specs
	// share one client address. Do not add another sign-in before this test; it would not get the
	// refusals in the order it expects.
	await signIn(page);
	const res = await context.request.post('/logout', { form: {}, headers: formHeaders });
	expect(res.url()).toMatch(/\/login$/);
	await page.goto('/week');
	await expect(page).toHaveURL(/\/login$/);
	await context.close();
});
