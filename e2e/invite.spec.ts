import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// What a browser sends with a plain form post.
const formHeaders = { origin: 'http://localhost:4173', accept: 'text/html' };
// The specs start signed in as the owner; this is a visitor who is not.
const signedOut = { cookies: [], origins: [] };

const jo = { name: 'Jo', email: 'jo@example.com', password: 'correct horse' };

async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
}

async function createInviteLink(page: Page) {
	await page.goto('/settings/accounts');
	await page.getByRole('button', { name: 'Create invite link' }).click();
	return page.getByLabel('Invite link').inputValue();
}

test('the owner invites someone, who joins as a member, and later removes them', async ({
	page,
	browser
}) => {
	await page.goto('/settings');
	await expect(page).toHaveURL(/\/settings\/yard$/);
	await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
	const link = await createInviteLink(page);
	expect(link).toMatch(/^http:\/\/localhost:4173\/invite\/[\w-]{43}$/);
	await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
	await expectAccessible(page);

	const context = await browser.newContext({ storageState: signedOut });
	const member = await context.newPage();
	const invitePage = await member.goto(link);
	// The address is the way in, so it must not travel to other sites as a referrer.
	expect(invitePage?.headers()['referrer-policy']).toBe('same-origin');
	await expectAccessible(member);
	await member.getByLabel('Name').fill(jo.name);
	await member.getByLabel('Email').fill(jo.email);
	await member.getByLabel('Password').fill(jo.password);
	await member.getByRole('button', { name: 'Create account' }).click();
	await expect(member).toHaveURL(/\/week$/);

	// A member may not manage accounts, by page or by posting to it.
	expect((await member.goto('/settings/accounts'))?.status()).toBe(403);
	await expect(member.getByText('Only the owner can do this.')).toBeVisible();
	await expect(member.getByRole('link', { name: 'Go to This week' })).toBeVisible();
	for (const action of ['invite', 'revoke', 'remove']) {
		const res = await context.request.post(`/settings/accounts?/${action}`, {
			form: { id: 'anything' },
			headers: formHeaders,
			maxRedirects: 0
		});
		expect(res.status(), action).toBe(403);
	}
	// Nor may they manage API keys, by page, by posting to it or over the key plugin's endpoints.
	expect((await member.goto('/settings/api-keys'))?.status()).toBe(403);
	for (const action of ['create', 'revoke']) {
		const res = await context.request.post(`/settings/api-keys?/${action}`, {
			form: { id: 'anything', name: 'Mine' },
			headers: formHeaders,
			maxRedirects: 0
		});
		expect(res.status(), action).toBe(403);
	}
	const plugin = await context.request.post('/api/auth/api-key/create', {
		headers: { origin: formHeaders.origin },
		data: { name: 'Mine' }
	});
	expect(plugin.status()).toBe(404);
	await member.goto('/settings');
	await expect(member).toHaveURL(/\/settings\/yard$/);
	await expect(member.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
	await expect(member.getByRole('navigation', { name: 'Settings' }).getByRole('link')).toHaveText([
		'Yard',
		'Areas'
	]);
	await expect(member.getByRole('main').getByRole('button', { name: 'Sign out' })).toBeVisible();
	await expectAccessible(member);
	// The Agromonitoring key is the owner's alone. This is here rather than with the yard settings,
	// where a second pending invite would get in the way of these specs.
	await expect(member.getByLabel('Yard name')).toBeVisible();
	await expect(member.getByLabel('Agromonitoring key')).toHaveCount(0);
	const agro = await context.request.post('/settings/yard?/agro', {
		form: { key: 'mine' },
		headers: formHeaders,
		maxRedirects: 0
	});
	expect(agro.status()).toBe(403);

	// The link is spent, and the list shows neither it nor its token.
	const visitor = await browser.newContext({ storageState: signedOut });
	const second = await visitor.newPage();
	await second.goto(link);
	await expect(
		second.getByRole('heading', { name: 'This invite link is no longer valid' })
	).toBeVisible();
	await expect(second.getByLabel('Password')).toHaveCount(0);
	await expectAccessible(second);
	await visitor.close();

	await page.reload();
	await expect(page.getByText('No invites are waiting to be used.')).toBeVisible();
	expect(await page.content()).not.toContain(link.split('/').at(-1));

	// Removing them ends the session they already have.
	await page.getByText(`Remove ${jo.name}`, { exact: true }).click();
	await page.getByRole('button', { name: `Yes, remove ${jo.name}` }).click();
	await expect(page.getByText(jo.email)).toHaveCount(0);
	await member.goto('/week');
	await expect(member).toHaveURL(/\/login$/);
	await context.close();
});

test('a revoked link, and one that never existed, get the same answer', async ({
	page,
	browser
}) => {
	const link = await createInviteLink(page);
	await page.getByRole('button', { name: /^Revoke/ }).click();
	await expect(page.getByText('No invites are waiting to be used.')).toBeVisible();

	const context = await browser.newContext({ storageState: signedOut });
	const answers: Array<[number, string]> = [];
	for (const url of [link, '/invite/no-such-token']) {
		const visitor = await context.newPage();
		const res = await visitor.goto(url);
		answers.push([res!.status(), await visitor.getByRole('main').innerText()]);
		await visitor.close();
	}
	expect(answers[0]).toEqual(answers[1]);
	expect(answers[0][1]).toContain('This invite link is no longer valid');
	await context.close();
});

test('the sign out button in settings works without JavaScript', async ({ browser }) => {
	const owner = await browser.newContext();
	const page = await owner.newPage();
	const link = await createInviteLink(page);
	await owner.close();

	// Joining signs in without the sign-in form, so this costs none of the sign-in limit.
	const context = await browser.newContext({ storageState: signedOut, javaScriptEnabled: false });
	const member = await context.newPage();
	await member.goto(link);
	await member.getByLabel('Name').fill('Ash');
	await member.getByLabel('Email').fill('ash@example.com');
	await member.getByLabel('Password').fill(jo.password);
	await member.getByRole('button', { name: 'Create account' }).click();
	await expect(member).toHaveURL(/\/week$/);

	await member.goto('/settings');
	await member.getByRole('main').getByRole('button', { name: 'Sign out' }).click();
	await expect(member).toHaveURL(/\/login$/);
	await context.close();
});
