import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import postgres from 'postgres';
import { databaseUrl } from './database';
import { completeYard, fillSeasons, ownerSession, pickDate } from './helpers';

// Each test starts from an install whose owner has not done the yard step, and leaves it done. Other
// specs running meanwhile are not sent back to that step: the server remembers there was a yard.
test.describe.configure({ mode: 'serial' });

async function removeYard() {
	const sql = postgres(databaseUrl, { max: 1 });
	try {
		await sql`delete from yard`;
	} finally {
		await sql.end();
	}
}

async function openYardStep(page: Page) {
	await removeYard();
	await page.goto('/setup/yard');
	await page.waitForLoadState('networkidle');
}

async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
}

test('a place from the search, a zone and two dates complete setup', async ({ page }) => {
	await openYardStep(page);

	await page.getByLabel('Town or ZIP code').fill('Columbia');
	await page.getByLabel('Town or ZIP code').press('Enter');
	await expect(page.getByText('Location data based on GeoNames')).toBeVisible();
	await expectAccessible(page);

	await completeYard(page);
	await expect(page.getByRole('banner').getByText('Zone 8b')).toBeVisible();

	await page.goto('/settings/yard');
	await expect(page.getByLabel('Yard name')).toHaveValue('Home');
	await expect(page.getByText('Columbia, South Carolina', { exact: true })).toBeVisible();
	await expect(
		page.getByRole('button', { name: 'Average last spring frost' })
	).toHaveAccessibleName('Average last spring frost March 20');
});

test('typed coordinates complete setup when the search is down', async ({ page }) => {
	await openYardStep(page);

	await page.getByLabel('Yard name').fill('Home');
	await expect(page.getByLabel('Latitude')).toHaveCount(0);
	await page.getByLabel('Town or ZIP code').fill('unavailable');
	await page.getByRole('button', { name: 'Search' }).click();
	await expect(page.getByText('Place search is not available right now.')).toBeVisible();

	await page.getByLabel('Place name').fill('Columbia, South Carolina');
	await page.getByLabel('Latitude').fill('200');
	await page.getByLabel('Longitude').fill('-81.03');
	await page.getByLabel('Time zone').fill('America/New_York');
	await fillSeasons(page);
	await page.getByRole('button', { name: 'Save yard' }).click();
	await expect(page.getByLabel('Latitude')).toHaveAccessibleDescription(/from -90 to 90/);
	await expect(page.getByLabel('Longitude')).toHaveValue('-81.03');
	await expectAccessible(page);

	await page.getByLabel('Latitude').fill('34.00');
	await page.getByLabel('Latitude').press('Enter');
	await expect(page).toHaveURL(/\/week$/);
	await expect(page.getByRole('banner').getByText('Zone 8b')).toBeVisible();
});

test('the calendar works from the keyboard, and has 29 February', async ({ page }) => {
	await page.goto('/settings/yard');
	await page.waitForLoadState('networkidle');

	const trigger = page.getByRole('button', { name: 'Average last spring frost' });
	await trigger.focus();
	await page.keyboard.press('Enter');
	const calendar = page.getByRole('dialog', { name: 'Average last spring frost' });
	await expect(calendar.getByRole('button', { name: 'March 20', exact: true })).toBeFocused();
	await expect(calendar).not.toContainText('2000');
	await expectAccessible(page);

	// Twenty days back is the end of February, which in this calendar has 29 days.
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('ArrowUp');
	for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
	await expect(calendar.getByRole('button', { name: 'February 29', exact: true })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(calendar).toBeHidden();
	await expect(trigger).toHaveAccessibleName('Average last spring frost February 29');
	await expect(trigger).toBeFocused();

	await page.getByRole('button', { name: 'Save yard' }).click();
	await expect(page.getByText('Yard saved.')).toBeVisible();
	await page.reload();
	await expect(trigger).toHaveAccessibleName('Average last spring frost February 29');

	await page.waitForLoadState('networkidle');
	await pickDate(page, 'Average last spring frost', 'March', 20);
	await page.getByRole('button', { name: 'Save yard' }).click();
	await expect(page.getByText('Yard saved.')).toBeVisible();
});

test('the yard step works without JavaScript', async ({ browser }) => {
	await removeYard();
	const context = await browser.newContext({
		storageState: ownerSession,
		javaScriptEnabled: false
	});
	const page = await context.newPage();
	await page.goto('/setup/yard');

	await page.getByLabel('Yard name').fill('Home');
	await page.getByLabel('USDA hardiness zone').selectOption('8b');
	await page.getByLabel('Town or ZIP code').fill('Columbia');
	await page.getByRole('button', { name: 'Search' }).click();
	await page.getByRole('button', { name: /^Columbia, South Carolina/ }).click();
	// What was already filled in is still there.
	await expect(page.getByLabel('Yard name')).toHaveValue('Home');
	await expect(page.getByLabel('USDA hardiness zone')).toHaveValue('8b');

	await page.getByLabel('Average last spring frost, as month and day').fill('03-20');
	await page.getByLabel('Average first fall frost, as month and day').fill('11-10');
	await page.getByRole('button', { name: 'Save yard' }).click();
	await expect(page).toHaveURL(/\/week$/);
	await expect(page.getByRole('banner').getByText('Zone 8b')).toBeVisible();
	await context.close();
});
