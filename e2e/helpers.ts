import { expect, type Page } from '@playwright/test';

export const owner = { name: 'Sam', email: 'sam@example.com', password: 'correct horse' };

/** Goes through first-run setup, on a database with no users. Leaves the owner signed in. */
export async function setupOwner(page: Page) {
	await page.goto('/setup');
	await page.getByLabel('Name').fill(owner.name);
	await page.getByLabel('Email').fill(owner.email);
	await page.getByLabel('Password').fill(owner.password);
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page).toHaveURL(/\/week$/);
}

/** Where the `setup` project saves the owner's session, for the specs that run after it. */
export const ownerSession = 'test-results/owner-session.json';

/**
 * Signs in as the owner that the `setup` project created. The real rate limit applies (three
 * attempts in ten seconds), so if it has been reached this waits and tries again. Most specs do not
 * need this: they start signed in, from `ownerSession`.
 */
export async function signIn(page: Page) {
	await expect(async () => {
		await page.goto('/login');
		await page.getByLabel('Email').fill(owner.email);
		await page.getByLabel('Password').fill(owner.password);
		await page.getByRole('button', { name: 'Sign in' }).click();
		await expect(page).toHaveURL(/\/week$/, { timeout: 2000 });
	}).toPass({ intervals: [11_000], timeout: 25_000 });
}
