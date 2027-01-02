import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import postgres from 'postgres';
import { addDays, diffDays, formatDate, formatLongDate, todayInZone } from '../src/lib/dates';
import { seriesOf } from '../src/lib/engine/triggers';
import { databaseUrls } from './database';

// This moves the shared yard and back, which drops its readings and fetches them again, so it has a
// project of its own that runs after the other specs that use this install.

const today = todayInZone(new Date(), 'America/New_York');
const year = today.slice(0, 4);
const newYear = `${year}-01-01`;
// The stub's first day is a week ago by the clock in UTC. A milestone is looked for from January 1.
const firstStubbed = addDays(new Date().toISOString().slice(0, 10), -7);
const happened = firstStubbed > newYear ? firstStubbed : newYear;

const watch = { measure: 'soil_temp', direction: 'rises', value: 10 } as const;
const title = 'Soil warms to 50°F';
const id = randomUUID();

const sql = postgres(databaseUrls.shared, { max: 1, onnotice: () => {} });
test.afterAll(async () => {
	await sql`delete from event where id = ${id}`;
	// Where the stub's search puts it, in case the test stopped between the two.
	await sql`update yard set latitude = 34.0007`;
	await sql.end();
});

test('a milestone is confirmed from the readings', async ({ page }) => {
	// It takes three finished days of the year, which the first days of January have not had.
	test.skip(diffDays(newYear, today) < 3, 'No three finished days of this year yet.');

	// Expected at the end of the year, so that only a confirmation puts it on an earlier day.
	const expected = `${year}-12-31`;
	await sql`insert into event ${sql({
		id,
		kind: 'milestone',
		title,
		year: Number(year),
		series: seriesOf(watch),
		watch: sql.json(watch),
		subject_type: 'yard',
		expected_start: expected,
		expected_end: expected,
		expected_by: 'fallback'
	})}`;

	// The yard is moved by picking its own town again, from somewhere it is put first.
	await sql`update yard set latitude = 33`;
	await page.goto('/settings/yard');
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Town or ZIP code').fill('Columbia');
	await page.getByRole('button', { name: 'Search', exact: true }).click();
	await page.getByRole('button', { name: /^Columbia, South Carolina/ }).click();
	await page.getByRole('button', { name: 'Save yard' }).click();

	// The move starts the daily job, which takes a moment.
	await expect(async () => {
		const [row] = await sql`select actual_by from event where id = ${id}`;
		expect(row.actual_by).toBe('engine');
	}).toPass({ timeout: 20_000 });

	await page.goto(`/calendar?month=${happened.slice(0, 7)}`);
	await page.waitForLoadState('networkidle');
	const day = page
		.getByRole('table')
		.getByRole('cell')
		.filter({ has: page.getByRole('link', { name: formatLongDate(happened, today) }) });
	const bar = day.getByRole('link', { name: title });
	await expect(bar).toContainText(`Happened ${formatDate(happened, today)}`);
	await bar.click();
	const detail = page.getByRole('region', { name: 'Event', exact: true });
	await expect(detail).toContainText('Read from the soil temperature.');
	await expect(detail.getByRole('button', { name: /^Undo/ })).toBeVisible();
	await expect(detail.getByRole('link', { name: /^(Edit|Delete)/ })).toHaveCount(0);
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);

	// Taking it back leaves it expected, until the next run reads it again.
	await detail.getByRole('button', { name: /^Undo/ }).click();
	// The date it was expected on is the one it was put in with, which rests on no weather data.
	await expect(detail).toContainText('Expected on the usual date for this yard.');
	await expect(detail.getByRole('link', { name: 'Open-Meteo.com' })).toHaveCount(0);
	await expect(detail.getByRole('button', { name: /^Happened/ })).toBeVisible();
});
