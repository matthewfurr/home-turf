import { expect, type Page } from '@playwright/test';

export const owner = { name: 'Sam', email: 'sam@example.com', password: 'correct horse' };

/** Picks a day of the year in one of the yard form's calendars. */
export async function pickDate(page: Page, label: string, month: string, day: number) {
	const trigger = page.getByRole('button', { name: label });
	const calendar = page.getByRole('dialog', { name: label });
	// The button does nothing until the page's script has started.
	await expect(async () => {
		await trigger.click();
		await expect(calendar).toBeVisible({ timeout: 1000 });
	}).toPass();
	await calendar.getByRole('combobox').selectOption({ label: month });
	await calendar.getByRole('button', { name: `${month} ${day}`, exact: true }).click();
	await expect(calendar).toBeHidden();
}

/** Fills the zone and the two frost dates of the yard form. */
export async function fillSeasons(page: Page) {
	await page.getByLabel('USDA hardiness zone').selectOption('8b');
	await pickDate(page, 'Average last spring frost', 'March', 20);
	await pickDate(page, 'Average first fall frost', 'November', 10);
}

/** Goes through the yard step, with the place from the stub search. */
export async function completeYard(page: Page) {
	await page.getByLabel('Yard name').fill('Home');
	await page.getByLabel('Town or ZIP code').fill('Columbia');
	await page.getByRole('button', { name: 'Search' }).click();
	await page.getByRole('button', { name: /^Columbia, South Carolina/ }).click();
	await fillSeasons(page);
	await page.getByRole('button', { name: 'Save yard' }).click();
	await expect(page).toHaveURL(/\/week$/);
}

/** Goes through first-run setup, on a database with no users. Leaves the owner signed in. */
export async function setupOwner(page: Page) {
	await page.goto('/setup');
	await page.getByLabel('Name').fill(owner.name);
	await page.getByLabel('Email').fill(owner.email);
	await page.getByLabel('Password').fill(owner.password);
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page).toHaveURL(/\/setup\/yard$/);
	await completeYard(page);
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
