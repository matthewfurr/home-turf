import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { owner, setupOwner, signIn } from './helpers';

// These share one new install and run in order: the first creates its owner.
test.describe.configure({ mode: 'serial' });

// What a browser sends with a plain form post.
const formHeaders = { origin: 'http://localhost:4173', accept: 'text/html' };

const eve = { name: 'Eve', email: 'eve@example.com', password: 'correct horse' };

async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
}

test('a new install opens on setup, which signs the owner in', async ({ page }) => {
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

	await setupOwner(page);
	await expect(page.getByRole('heading', { name: 'This week' })).toBeVisible();
});

test('signing out closes the app, and signing in opens it again', async ({ page }) => {
	await signIn(page);
	for (const path of ['/login', '/setup']) {
		await page.goto(path);
		await expect(page).toHaveURL(/\/week$/);
	}

	const [cookie] = await page.context().cookies();
	expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax' });

	await page.getByRole('button', { name: owner.name }).click();
	await page.getByRole('menuitem', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login$/);
	expect(await page.context().cookies()).toEqual([]);

	// The old session is over on the server too, not only forgotten by the browser.
	await page.context().addCookies([cookie]);
	await page.goto('/week');
	await expect(page).toHaveURL(/\/login$/);
	await expectAccessible(page);

	await signIn(page);
});

test('setup and sign-in cannot be used to add or find accounts', async ({ page, request }) => {
	const setup = await request.post('/setup', {
		form: eve,
		headers: formHeaders,
		maxRedirects: 0
	});
	expect(setup.status()).toBe(303);
	expect(setup.headers().location).toBe('/login');

	const messages: string[] = [];
	for (const [email, password] of [
		[eve.email, eve.password],
		[owner.email, 'wrong password']
	]) {
		await page.goto('/login');
		await page.getByLabel('Email').fill(email);
		await page.getByLabel('Password').fill(password);
		await page.getByRole('button', { name: 'Sign in' }).click();
		messages.push(await page.getByRole('alert').innerText());
		await expect(page.getByLabel('Email')).toHaveValue(email);
	}
	expect(messages).toEqual(Array(2).fill('That email and password do not match an account.'));
});

test('signed-out requests to the app go to sign-in', async ({ request }) => {
	const responses = [
		await request.get('/', { maxRedirects: 0 }),
		await request.get('/home', { maxRedirects: 0 }),
		await request.get('/week', { maxRedirects: 0 }),
		await request.post('/week', { form: { a: '1' }, headers: formHeaders, maxRedirects: 0 }),
		await request.post('/week?/save', { form: { a: '1' }, headers: formHeaders, maxRedirects: 0 }),
		await request.post('/logout', { form: {}, headers: formHeaders, maxRedirects: 0 })
	];
	for (const res of responses) {
		expect(res.status(), res.url()).toBe(303);
		expect(res.headers().location, res.url()).toBe('/login');
	}
	// Client-side navigation asks for data, and is told to go to sign-in in the body.
	const data = await request.get('/week/__data.json');
	expect(await data.json()).toMatchObject({ type: 'redirect', location: '/login' });
});

test('signing in and out works without JavaScript', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	await signIn(page);
	const res = await page.request.post('/logout', {
		form: {},
		headers: formHeaders
	});
	expect(res.url()).toMatch(/\/login$/);
	await page.goto('/week');
	await expect(page).toHaveURL(/\/login$/);
	await context.close();
});
