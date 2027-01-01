import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator } from '@playwright/test';
import postgres from 'postgres';
import { todayInZone } from '../src/lib/dates';
import { databaseUrls } from './database';

// Setup saved a yard, whose readings came from the stub. These put readings of their own in place of
// those, to say which day they are for.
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

for (const daysAgo of [0, 3]) {
	test(`a reading of ${daysAgo} days ago is shown with its date`, async ({ page }) => {
		const date = await readingFrom(daysAgo);
		await page.goto('/week');
		const soil = page.getByRole('banner').getByRole('listitem').filter({ hasText: 'Soil' });
		// A year other than this one is named too.
		await expect(soil).toHaveText(new RegExp(`^Soil 58°F, ${date}(, \\d{4})?$`));
	});
}

const credit = { name: 'Weather data by Open-Meteo.com' };

test('a reading from Agromonitoring names it, and does not credit Open-Meteo', async ({ page }) => {
	const banner = page.getByRole('banner');
	// Tried again, since removing a key in the yard settings spec, which runs alongside, drops every
	// reading of this kind.
	await expect(async () => {
		await readingFrom(0);
		await sql`update soil_reading set source = 'agromonitoring', depth_cm = 10`;
		await page.goto('/week');
		await expect(banner.getByText('Agromonitoring', { exact: true })).toBeVisible({
			timeout: 1000
		});
	}).toPass();
	await expect(banner.getByRole('link', credit)).toHaveCount(0);
});

async function expectCredit(link: Locator) {
	await expect(link).toHaveAttribute('href', 'https://open-meteo.com/');
	await expect(link).toHaveAttribute('target', '_blank');
	await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
}

test('the reading is credited beside it, where a finger can reach on a phone', async ({ page }) => {
	await readingFrom(1);
	const link = page.getByRole('banner').getByRole('link', credit);
	await page.goto('/week');
	await expectCredit(link);

	// On a phone the top bar is on the home screen.
	await page.setViewportSize({ width: 375, height: 812 });
	await page.goto('/home');
	await expectCredit(link);
	const tappable = await link.evaluate((element) => {
		const { left, width, bottom } = element.getBoundingClientRect();
		let height = 0;
		for (let y = Math.ceil(bottom) + 10; y > 0; y--) {
			if (document.elementFromPoint(left + width / 2, y) === element) height++;
		}
		return height;
	});
	expect(tappable).toBeGreaterThanOrEqual(44);
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
});

test('the yard settings credit the weather data', async ({ page }) => {
	await page.goto('/settings/yard');
	await expectCredit(page.getByRole('main').getByRole('link', credit));
});
