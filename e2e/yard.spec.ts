import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Cookie, type Page } from '@playwright/test';
import { fillSeasons, owner, pickDate } from './helpers';

// First run on an install that nothing else uses. `setup.spec.ts` takes the yard step with a place
// from the search; here the search is down, and the location is typed. These run in order.
test.describe.configure({ mode: 'serial' });

let session: Cookie[];

async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
}

async function searchFor(page: Page, query: string) {
	await page.getByLabel('Town or ZIP code').fill(query);
	await page.getByRole('button', { name: 'Search' }).click();
}

test('when the search is down, the form asks for the location', async ({ page }) => {
	await page.goto('/setup');
	await page.getByLabel('Name').fill(owner.name);
	await page.getByLabel('Email').fill(owner.email);
	await page.getByLabel('Password').fill(owner.password);
	await page.getByRole('button', { name: 'Create account' }).click();
	await expect(page).toHaveURL(/\/setup\/yard$/);
	session = await page.context().cookies();

	await page.getByLabel('Yard name').fill('Home');
	await expect(page.getByLabel('Latitude')).toHaveCount(0);
	await searchFor(page, 'unavailable');
	await expect(page.getByText('Place search is not available right now.')).toBeVisible();

	await page.getByLabel('Place name').fill('Columbia, South Carolina');
	await page.getByLabel('Latitude').fill('200');
	await page.getByLabel('Longitude').fill('-81.03');
	await page.getByLabel('Time zone').fill('America/New_York');
	await fillSeasons(page);
	await page.getByLabel('Latitude').press('Enter');
	await expect(page.getByLabel('Latitude')).toHaveAccessibleDescription(/from -90 to 90/);
	await expect(page.getByLabel('Longitude')).toHaveValue('-81.03');
	await expectAccessible(page);
});

test('typed coordinates complete setup, even without JavaScript', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	await context.addCookies(session);
	const page = await context.newPage();
	await page.goto('/setup/yard');

	await page.getByLabel('Yard name').fill('Home');
	await page.getByLabel('USDA hardiness zone').selectOption('8b');
	await searchFor(page, 'Columbia');
	await page.getByRole('button', { name: /^Columbia, South Carolina/ }).click();
	// Picking fills the location in, and what was already filled in is still there.
	await expect(page.getByText('Columbia, South Carolina', { exact: true })).toBeVisible();
	await expect(page.getByLabel('Yard name')).toHaveValue('Home');
	await expect(page.getByLabel('USDA hardiness zone')).toHaveValue('8b');

	await searchFor(page, 'unavailable');
	await page.getByLabel('Latitude').fill('34.00');
	await page.getByLabel('Longitude').fill('-81.03');
	await page.getByLabel('Average last spring frost, as month and day').fill('03-20');
	await page.getByLabel('Average first fall frost, as month and day').fill('11-10');
	await page.getByRole('button', { name: 'Save yard' }).click();
	await expect(page).toHaveURL(/\/week$/);
	await expect(page.getByRole('banner').getByText('Zone 8b')).toBeVisible();
	await context.close();
});

test('a date changed in Settings is kept', async ({ page }) => {
	await page.context().addCookies(session);
	await page.goto('/settings/yard');
	const trigger = page.getByRole('button', { name: 'Average last spring frost' });

	await pickDate(page, 'Average last spring frost', 'February', 29);
	await page.getByRole('button', { name: 'Save yard' }).click();
	await expect(page.getByText('Yard saved.')).toBeVisible();
	await page.reload();
	await expect(trigger).toHaveAccessibleName('Average last spring frost February 29');
});
