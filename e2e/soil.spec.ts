import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import postgres from 'postgres';
import { todayInZone } from '../src/lib/dates';
import { databaseUrls } from './database';

// The daily job ran before there was a yard, so these put the readings there themselves.
test.describe.configure({ mode: 'serial' });

let sql: postgres.Sql;

test.beforeAll(() => {
	sql = postgres(databaseUrls.shared, { max: 1, onnotice: () => {} });
});
test.afterAll(async () => {
	await sql`delete from soil_reading`;
	await sql.end();
});

/** Leaves one reading of 14.5°C, so many days before today in the yard. */
async function readingFrom(daysAgo: number): Promise<string> {
	const today = todayInZone(new Date(), 'America/New_York');
	const day = new Date(Date.parse(today) - daysAgo * 86_400_000);
	await sql`delete from soil_reading`;
	await sql`insert into soil_reading
		values (${day.toISOString().slice(0, 10)}, 6, 'open-meteo', 14.5, 12, 17, now())`;
	return new Intl.DateTimeFormat('en-US', {
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	}).format(day);
}

test('the top bar shows no soil temperature without a reading', async ({ page }) => {
	await sql`delete from soil_reading`;
	await page.goto('/week');
	await expect(page.getByRole('banner').getByText('Zone 8b')).toBeVisible();
	await expect(page.getByRole('banner')).not.toContainText('Soil');
});

test('a recent reading is shown, with its date to hand', async ({ page }) => {
	const date = await readingFrom(2);
	await page.goto('/week');
	const soil = page.getByRole('banner').getByRole('listitem').filter({ hasText: 'Soil' });
	await expect(soil).toHaveText('Soil 58°F');
	// A year other than this one is named too.
	await expect(soil).toHaveAccessibleDescription(
		new RegExp(`^Soil temperature on ${date}(, \\d{4})?$`)
	);
});

test('an old reading says when it is from', async ({ page }) => {
	const date = await readingFrom(3);
	await page.goto('/week');
	const soil = page.getByRole('banner').getByRole('listitem').filter({ hasText: 'Soil' });
	await expect(soil).toHaveText(new RegExp(`^Soil 58°F\\s·\\s${date}(, \\d{4})?$`));
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
});

test('the yard settings credit the weather data', async ({ page }) => {
	await page.goto('/settings/yard');
	const link = page.getByRole('link', { name: 'Weather data by Open-Meteo.com' });
	await expect(link).toHaveAttribute('href', 'https://open-meteo.com/');
	await expect(link).toHaveAttribute('target', '_blank');
	await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});
