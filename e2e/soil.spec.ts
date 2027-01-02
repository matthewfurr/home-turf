import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator } from '@playwright/test';
import postgres from 'postgres';
import { todayInZone } from '../src/lib/dates';
import { databaseUrls } from './database';

// Setup saved a yard, whose readings came from the stub. These put readings of their own in place of
// those, to say which day they are for. Whatever writes or shows a reading is tested here, so that it
// runs in turn: saving an Agromonitoring key stores one for today.
test.describe.configure({ mode: 'serial' });

let sql: postgres.Sql;

test.beforeAll(() => {
	sql = postgres(databaseUrls.shared, { max: 1, onnotice: () => {} });
});
test.afterAll(async () => {
	await sql`delete from soil_reading`;
	// Left behind only if the key's test failed before removing it.
	await sql`delete from agromonitoring`;
	await sql`delete from agro_sample`;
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

test('the owner sets an Agromonitoring key, which is never shown again', async ({ page }) => {
	const key = 'stub-key-0f3a9c';
	await page.goto('/settings/yard');
	await page.waitForLoadState('networkidle');
	const field = page.getByLabel('Agromonitoring key');
	await expect(field).toHaveAccessibleDescription(/With a key, soil temperature comes from/);
	const set = page.getByText('A key is set.');
	await expect(set).toHaveCount(0);

	const save = page.getByRole('button', { name: 'Save key' });
	await save.click();
	await expect(field).toHaveAccessibleDescription(/Type the key first\./);

	await field.fill('refused-key');
	await save.click();
	await expect(field).toHaveAccessibleDescription(/Agromonitoring did not accept that key\./);
	await expect(set).toHaveCount(0);

	await field.fill(key);
	await save.click();
	const saved = page.getByRole('status').filter({ hasText: 'Key saved.' });
	await expect(saved).toHaveText('Key saved. Soil temperature now comes from Agromonitoring.');
	await expect(set).toBeVisible();
	await expect(field).toHaveValue('');
	// The sample taken on saving: 15°C from the stub, and its source named.
	const banner = page.getByRole('banner');
	await expect(banner.getByRole('listitem').filter({ hasText: 'Soil' })).toHaveText(/^Soil 59°F, /);
	await expect(banner.getByText('From Agromonitoring', { exact: true })).toBeVisible();
	// The forecast, past years and rain still come from Open-Meteo, so its credit stays.
	await expectCredit(banner.getByRole('link', credit));
	// The longer bar of an install with a key still leaves the user menu on a tablet's screen.
	await page.setViewportSize({ width: 768, height: 1024 });
	const [scrolled, shown] = await page.evaluate(() => [
		document.documentElement.scrollWidth,
		document.documentElement.clientWidth
	]);
	expect(scrolled).toBeLessThanOrEqual(shown);
	await expect(banner.getByRole('button')).toBeInViewport({ ratio: 1 });
	await page.setViewportSize({ width: 1280, height: 720 });
	expect(await page.content()).not.toContain(key);
	// Nor is it in the page as the server sends it, or in the data behind it.
	await page.reload();
	await expect(set).toBeVisible();
	for (const path of ['/settings/yard', '/settings/yard/__data.json']) {
		expect(await (await page.request.get(path)).text(), path).not.toContain(key);
	}

	await page.setViewportSize({ width: 375, height: 812 });
	const remove = page.getByText('Remove the key', { exact: true });
	for (const control of [field, save, remove]) {
		expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	}
	await remove.click();
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
	await page.getByRole('button', { name: 'Yes, remove the key' }).click();
	await expect(set).toHaveCount(0);
});
