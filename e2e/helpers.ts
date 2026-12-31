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

/** Signs in as the owner that the `setup` project created. */
export async function signIn(page: Page) {
	await page.goto('/login');
	await page.getByLabel('Email').fill(owner.email);
	await page.getByLabel('Password').fill(owner.password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(/\/week$/);
}
