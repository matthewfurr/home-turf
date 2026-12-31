import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ownerSession } from './helpers';

async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
}

async function add(page: Page, name: string) {
	const section = page.getByRole('region', { name: 'Add an area' });
	await section.getByLabel('Name').fill(name);
	await section.getByRole('button', { name: 'Add area' }).click();
}

const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });

test('an area is added, renamed and archived', async ({ page }) => {
	await page.goto('/settings/areas');
	await page.waitForLoadState('networkidle');
	const section = page.getByRole('region', { name: 'Add an area' });

	await add(page, '   ');
	await expect(section.getByLabel('Name')).toHaveAccessibleDescription(
		'Enter a name for the area.'
	);
	await expectAccessible(page);

	await section.getByLabel('Kind').selectOption('bed');
	await section.getByLabel('Notes').fill('Full sun');
	await add(page, 'Front bed');
	await expect(row(page, 'Front bed')).toContainText('Bed');
	await expect(row(page, 'Front bed')).toContainText('Full sun');
	await expect(section.getByLabel('Name')).toHaveValue('');

	await page.getByText('Edit Front bed', { exact: true }).click();
	const edit = row(page, 'Front bed');
	await expect(edit.getByLabel('Name')).toHaveValue('Front bed');
	await expect(edit.getByLabel('Kind')).toHaveValue('bed');
	await expectAccessible(page);
	await edit.getByLabel('Name').fill('Rose bed');
	await edit.getByLabel('Kind').selectOption('planting');
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(row(page, 'Rose bed')).toContainText('Planting');
	await expect(edit.getByRole('button', { name: 'Save' })).toBeHidden();

	await page.getByText('Archive Rose bed', { exact: true }).click();
	await expectAccessible(page);
	await page.getByRole('button', { name: 'Yes, archive Rose bed' }).click();
	await expect(row(page, 'Rose bed')).toHaveCount(0);
});

test('adding, editing and archiving work without JavaScript', async ({ browser }) => {
	const context = await browser.newContext({
		storageState: ownerSession,
		javaScriptEnabled: false
	});
	const page = await context.newPage();
	await page.goto('/settings/areas');
	await add(page, 'Side lawn');

	await page.getByText('Edit Side lawn', { exact: true }).click();
	const edit = row(page, 'Side lawn');
	await edit.getByLabel('Name').fill('  ');
	await edit.getByRole('button', { name: 'Save' }).click();
	// The form that was refused is still open, saying why.
	await expect(edit.getByLabel('Name')).toHaveAccessibleDescription('Enter a name for the area.');

	await page.getByText('Archive Side lawn', { exact: true }).click();
	await page.getByRole('button', { name: 'Yes, archive Side lawn' }).click();
	await expect(row(page, 'Side lawn')).toHaveCount(0);
	await context.close();
});
