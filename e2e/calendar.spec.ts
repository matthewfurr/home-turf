import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import postgres from 'postgres';
import { formatLongDate, todayInZone } from '../src/lib/dates';
import { databaseUrls } from './database';
import { ownerSession } from './helpers';

// Other specs use the same install, so these look only at what they have made themselves. They do it
// in months of their own, far enough ahead that nothing else is in them.
const run = randomUUID().slice(0, 8);
const today = todayInZone(new Date(), 'America/New_York');
const year = Number(today.slice(0, 4)) + 3;
const bloom = `Camellia bloom ${run}`;

const sql = postgres(databaseUrls.shared, { max: 1 });
test.afterEach(async () => {
	// What a failed test left behind. One that passes has deleted its own.
	await sql`delete from task where title like ${`%${run}`}`;
	await sql`delete from event where title like ${`%${run}`}`;
});
test.afterAll(async () => {
	await sql.end();
});

const grid = (page: Page) => page.getByRole('table');
const panel = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const longDate = (date: string) => formatLongDate(date, today);

async function open(page: Page, path: string) {
	await page.goto(path);
	await page.waitForLoadState('networkidle');
}

async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
}

/** Fills the event form that is open. */
async function fillEvent(page: Page, title: string, end?: string) {
	await page.getByLabel('Title').fill(title);
	if (end) {
		await page.getByLabel('Longer').check();
		await page.getByLabel('End', { exact: true }).fill(end);
	}
}

/** The outlines along the first piece of an event's bar: a cap at an end that is confirmed, and the rest. */
function outline(page: Page, title: string) {
	return grid(page)
		.getByRole('link', { name: title })
		.first()
		.evaluate((bar) => {
			const parts = bar.querySelectorAll('[aria-hidden] > span');
			return [...parts].map((part) => getComputedStyle(part).borderTopStyle);
		});
}

test('the frost events from setup are in their months', async ({ page }) => {
	const thisYear = today.slice(0, 4);
	await open(page, `/calendar?month=${thisYear}-03`);
	const spring = grid(page).getByRole('link', { name: 'Last spring frost' });
	await expect(
		grid(page)
			.getByRole('cell')
			.filter({ has: page.getByRole('link', { name: longDate(`${thisYear}-03-20`) }) })
	).toContainText('Last spring frost');
	await spring.click();
	const detail = panel(page, 'Event');
	await expect(detail).toContainText('Whole yard');
	await expect(detail).toContainText('This date comes from your yard profile');
	await expect(detail.getByRole('link', { name: /yard settings/ })).toHaveAttribute(
		'href',
		'/settings/yard'
	);
	await expect(detail.getByRole('link', { name: /^(Edit|Delete)/ })).toHaveCount(0);

	await open(page, `/calendar?month=${thisYear}-11`);
	await expect(grid(page).getByRole('link', { name: 'First fall frost' })).toBeVisible();
});

test('an event is added from a day, confirmed, edited and deleted', async ({ page }) => {
	const month = `${year}-02`;
	await open(page, `/calendar?month=${month}`);
	const day = grid(page).getByRole('link', { name: longDate(`${month}-10`) });
	await day.focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('heading', { name: longDate(`${month}-10`) })).toBeFocused();
	await page.getByRole('link', { name: 'Add an event' }).click();
	await expect(page.getByLabel('Title')).toBeFocused();
	await expect(page.getByRole('textbox', { name: 'Date' })).toHaveValue(`${month}-10`);
	await expect(page.getByLabel('End', { exact: true })).toBeHidden();

	await page.getByRole('button', { name: 'Add event' }).click();
	await expect(page.getByLabel('Title')).toHaveAccessibleDescription('Enter a title.');
	await expect(page.getByLabel('Title')).toBeFocused();
	await expectAccessible(page);

	await fillEvent(page, bloom, `${month}-05`);
	await page.getByRole('button', { name: 'Add event' }).click();
	await expect(page.getByLabel('End', { exact: true })).toHaveAccessibleDescription(
		"The end can't be before the start."
	);
	await page.getByLabel('End', { exact: true }).fill(`${month}-17`);
	await page.getByRole('button', { name: 'Add event' }).click();

	// Eight days are always on two rows.
	const bars = grid(page).getByRole('link', { name: bloom });
	await expect(bars).toHaveCount(2);
	await expect(page.getByRole('status')).toContainText(`“${bloom}” is saved. Expected`);
	const rows = grid(page)
		.getByRole('row')
		.filter({ has: page.getByRole('link', { name: bloom }) });
	await expect(rows).toHaveCount(2);
	expect(await outline(page, bloom)).toEqual(['dashed']);

	// It starts on the 10th. A day in the middle of it says so too, with nothing more to tab to.
	// Not a Sunday, where the bar's second piece starts.
	const middle = new Date(`${month}-14`).getUTCDay() === 0 ? 13 : 14;
	const later = grid(page)
		.getByRole('cell')
		.filter({ has: page.getByRole('link', { name: longDate(`${month}-${middle}`) }) });
	await expect(later).toContainText(`Also on this day: ${bloom}`);

	const detail = panel(page, 'Event');
	await expect(page.getByRole('heading', { name: 'Event', exact: true })).toBeFocused();
	await expect(detail).toContainText('Nothing confirmed yet.');
	const confirm = async (edge: string, date: string) => {
		await detail.getByText('On another date').click();
		await detail.getByLabel('Date').fill(date);
		if (edge === 'Started') await detail.getByLabel(edge).check();
		await detail.getByRole('button', { name: /^(Save date|Finished then)/ }).click();
	};
	await confirm('Started', `${month}-28`);
	await expect(detail.getByRole('alert')).toContainText("The start can't be after the end date");
	// What came of this takes the place of what was said before.
	await expect(page.getByRole('status')).not.toContainText('is saved');
	await detail.getByLabel('Date').fill(`${month}-10`);
	await detail.getByRole('button', { name: 'Save date' }).click();
	await expect(page.getByRole('status')).toContainText('expected to finish');
	await expect(page.getByRole('article', { name: bloom })).toBeFocused();
	expect(await outline(page, bloom)).toEqual(['solid', 'dashed']);
	await confirm('Finished', `${month}-18`);
	await expect(detail.getByRole('button', { name: /^Undo/ })).toHaveCount(2);
	expect(await outline(page, bloom)).toEqual(['solid']);
	await expectAccessible(page);

	// The finish that is confirmed is before the new start. That is no field of this form.
	await detail.getByRole('link', { name: 'Edit' }).click();
	await page.getByLabel('One day').check();
	await page.getByRole('button', { name: 'Save event' }).click();
	await expect(page.getByRole('alert')).toContainText('A one-day event has one actual date.');
	await expectAccessible(page);
	await page.getByRole('link', { name: 'Cancel' }).click();
	await expect(page.getByRole('heading', { name: 'Event', exact: true })).toBeFocused();

	// Reached again later, it can still be undone.
	await page.reload();
	await page.waitForLoadState('networkidle');
	await detail.getByRole('button', { name: 'Undo finished' }).click();
	await expect(detail).toContainText('Finish not confirmed yet.');

	await detail.getByRole('link', { name: 'Edit' }).click();
	await page.getByLabel('Title').fill(`Late ${bloom}`);
	await page.getByRole('button', { name: 'Save event' }).click();
	await expect(bars.first()).toContainText(`Late ${bloom}`);

	const [{ id }] = await sql`select id from event where title = ${`Late ${bloom}`}`;
	await sql`
		insert into task (id, title, notes, due_start, due_end, status, origin, created_at,
			anchor_event_id, anchor_edge, anchor_offset_days, anchor_window_days)
		values (${randomUUID()}, ${`Trim ${run}`}, '', ${`${month}-17`}, ${`${month}-20`}, 'todo',
			'manual', now(), ${id as string}, 'end', 0, 4)`;
	await detail.getByRole('link', { name: 'Delete' }).click();
	await expect(page.getByRole('link', { name: 'Cancel' })).toBeFocused();
	await expect(detail).toContainText('One task follows it, and will keep its dates.');
	await expectAccessible(page);
	await detail.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(page.getByRole('status')).toContainText('The event is deleted.');
	await expect(bars).toHaveCount(0);
	await expect(grid(page).getByRole('link', { name: `Trim ${run}` })).toBeVisible();
});

test('a task is added from a day, done, reopened and deleted', async ({ page }) => {
	const month = `${year}-04`;
	const title = `Mulch ${run}`;
	await open(page, `/calendar?month=${month}&day=${month}-14`);
	await page.getByRole('link', { name: 'Add a task' }).click();
	await expect(page.getByLabel('Start')).toHaveValue(`${month}-14`);
	await expect(page.getByLabel('End', { exact: true })).toHaveValue(`${month}-14`);
	await page.getByLabel('Title').fill(title);
	await page.getByRole('button', { name: 'Add task' }).click();

	const cell = grid(page)
		.getByRole('cell')
		.filter({ has: page.getByRole('link', { name: longDate(`${month}-14`) }) });
	const chip = cell.getByRole('link', { name: title });
	await expect(chip).toBeVisible();
	await expect(page.getByRole('status')).toContainText(`“${title}” is saved`);

	const detail = panel(page, 'Task');
	await detail.getByRole('button', { name: 'Done' }).click();
	await expect(page.getByRole('status')).toContainText(`“${title}” is done.`);
	await expect(page.getByRole('heading', { name: 'Task', exact: true })).toBeFocused();
	await expect(chip).toHaveAccessibleName(`${title} , Done today`);
	await expectAccessible(page);
	await detail.getByRole('button', { name: 'Reopen' }).click();

	// Closing goes back to the day it was opened from, and then to the month.
	await detail.getByRole('link', { name: 'Close' }).click();
	const dayPanel = panel(page, longDate(`${month}-14`));
	await expect(dayPanel).toContainText(title);
	await expect(page.getByRole('heading', { name: longDate(`${month}-14`) })).toBeFocused();
	await dayPanel.getByRole('link', { name: 'Close' }).click();
	await expect(cell.getByRole('link', { name: longDate(`${month}-14`) })).toBeFocused();

	await chip.press('Enter');
	await page.getByRole('button', { name: `More for ${title}` }).click();
	await page.getByRole('menuitem', { name: 'Delete' }).click();
	await page.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(page.getByRole('status')).toContainText('The task is deleted.');
	await expect(chip).toHaveCount(0);
});

test('what is typed for one event is not carried to the next', async ({ page }) => {
	const month = `${year}-06`;
	const [first, second] = [`Iris bloom ${run}`, `Rose bloom ${run}`];
	for (const [i, title] of [first, second].entries()) {
		await sql`
			insert into event (id, kind, title, subject_type, expected_start, expected_end)
			values (${`e${i}-${run}`}, 'custom', ${title}, 'yard', ${`${month}-05`}, ${`${month}-20`})`;
	}
	await open(page, `/calendar?month=${month}`);
	const detail = panel(page, 'Event');
	await grid(page).getByRole('link', { name: first }).first().click();
	await detail.getByText('On another date').click();
	await detail.getByLabel('Finished').check();
	await detail.getByLabel('Date').fill(`${month}-18`);

	await grid(page).getByRole('link', { name: second }).first().click();
	await expect(detail.getByRole('article', { name: second })).toBeVisible();
	await expect(detail.getByLabel('Date')).toBeHidden();
	await detail.getByText('On another date').click();
	await expect(detail.getByLabel('Date')).toHaveValue(today);
	await expect(detail.getByLabel('Finished')).not.toBeChecked();
	await detail.getByRole('button', { name: 'Save date' }).click();
	await expect(detail.getByRole('alert')).toHaveText('Choose what to confirm.');
	expect(
		await sql`select 1 from event where title like ${`%${run}`} and actual_end is not null`
	).toHaveLength(0);
});

test('leaving while a save is under way is not undone when it is saved', async ({ page }) => {
	const month = `${year}-11`;
	const saved = () => sql`select 1 from event where title = ${bloom}`;
	let answer = () => {};
	let arrive = () => {};
	const answered = new Promise<void>((resolve) => (answer = resolve));
	const arrived = new Promise<void>((resolve) => (arrive = resolve));
	await open(page, `/calendar?month=${month}&day=${month}-20&add=event`);
	await page.route(/createEvent/, async (route) => {
		const response = await route.fetch({ maxRedirects: 0 });
		await answered;
		await route.fulfill({ response });
	});
	await fillEvent(page, bloom, `${year}-12-15`);
	await page.getByRole('button', { name: 'Add event' }).click();
	await expect.poll(saved).toHaveLength(1);

	// The answer comes while the next month is still loading.
	await page.route(/__data\.json/, async (route) => {
		await arrived;
		await route.continue();
	});
	const asked = page.waitForRequest(/__data\.json/);
	await page.getByRole('link', { name: /^Next month/ }).click();
	await asked;
	const response = page.waitForResponse(/createEvent/);
	answer();
	await (await response).finished();
	arrive();
	await expect(page).toHaveURL(`/calendar?month=${year}-12`);
	// What was saved is there.
	await expect(grid(page).getByRole('link', { name: bloom }).first()).toBeVisible();
	await expect(panel(page, 'Event')).toHaveCount(0);
});

test('a day with more than fits opens to show the rest', async ({ page }) => {
	const date = `${year}-05-15`;
	for (let i = 1; i <= 6; i++) {
		await sql`
			insert into task (id, title, notes, due_start, due_end, status, origin, created_at)
			values (${randomUUID()}, ${`Job ${i} ${run}`}, '', ${date}, ${date}, 'todo', 'manual', now())`;
	}
	await open(page, `/calendar?month=${year}-05`);
	await expect(grid(page).getByRole('link', { name: run })).toHaveCount(3);
	await grid(page).getByRole('link', { name: '+3 more' }).click();
	await expect(panel(page, longDate(date)).getByRole('link', { name: run })).toHaveCount(6);
	const day = grid(page).getByRole('link', { name: longDate(date) });
	await expect(day).toHaveAttribute('aria-current', 'true');
	await expect(day).toContainText('Open');
});

test('the month is in the address, and Today goes back', async ({ page }) => {
	const month = (page: Page, name: string) =>
		expect(page.getByRole('heading', { level: 2 })).toHaveText(name);
	const names = (value: string) =>
		new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
			new Date(`${value}-01`)
		);
	await open(page, '/calendar?month=2031-12');
	const next = page.getByRole('link', { name: /^Next month/ });
	await next.press('Enter');
	await month(page, 'January 2032');
	await expect(next).toBeFocused();
	await page.getByRole('link', { name: /^Previous month/ }).click();
	await month(page, 'December 2031');
	await page.getByRole('link', { name: 'Today' }).click();
	await month(page, names(today.slice(0, 7)));
	const now = grid(page).locator('[aria-current="date"]');
	await expect(now).toContainText('Today');
	await expect(now).toHaveAccessibleName(new RegExp(longDate(today)));

	for (const bad of ['month=2027-13', 'month=x&day=%00&event=%00&open=edit', 'add=x&task=nope']) {
		const res = await page.goto(`/calendar?${bad}`);
		expect(res?.status()).toBe(200);
		await month(page, names(today.slice(0, 7)));
	}
});

test('everything works without JavaScript', async ({ browser }) => {
	const context = await browser.newContext({
		storageState: ownerSession,
		javaScriptEnabled: false
	});
	const page = await context.newPage();
	const month = `${year}-07`;
	await page.goto(`/calendar?month=${month}`);
	await grid(page)
		.getByRole('link', { name: longDate(`${month}-06`) })
		.click();
	await page.getByRole('link', { name: 'Add an event' }).click();
	await page.getByRole('button', { name: 'Add event' }).click();
	await expect(page.getByLabel('Title')).toHaveAccessibleDescription('Enter a title.');
	await fillEvent(page, bloom, `${month}-13`);
	await page.getByRole('button', { name: 'Add event' }).click();
	await expect(grid(page).getByRole('link', { name: bloom })).toHaveCount(2);

	const detail = panel(page, 'Event');
	await detail.getByText('On another date').click();
	await detail.getByLabel('Started').check();
	await detail.getByLabel('Date').fill(`${month}-07`);
	await detail.getByRole('button', { name: 'Save date' }).click();
	await expect(page.getByRole('status')).toContainText('expected to finish');
	await detail.getByRole('button', { name: 'Undo started' }).click();
	await expect(detail).toContainText('Nothing confirmed yet.');
	await detail.getByRole('link', { name: 'Delete' }).click();
	await detail.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(grid(page).getByRole('link', { name: bloom })).toHaveCount(0);
	await context.close();
});

test('on a phone the month is a list of days', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 812 });
	const month = `${year}-08`;
	await open(page, `/calendar?month=${month}`);
	await expect(grid(page)).toBeHidden();
	await expect(page.getByRole('link', { name: 'Today' })).toBeVisible();
	await page.getByText('Nothing planned').click();
	await page.getByRole('link', { name: longDate(`${month}-10`) }).click();
	await page.getByRole('link', { name: 'Add an event' }).click();
	await expectAccessible(page);
	await fillEvent(page, bloom, `${month}-20`);
	await page.getByRole('button', { name: 'Add event' }).click();
	await expect(panel(page, 'Event')).toContainText(bloom);
	await expectAccessible(page);

	await panel(page, 'Event').getByRole('link', { name: 'Close' }).click();
	await page.getByRole('link', { name: 'Close' }).click();
	const entries = page.getByRole('link', { name: bloom });
	await expect(entries).toHaveCount(2);
	await expect(entries.last()).toContainText('Last day');
	await expectAccessible(page);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);

	await entries.first().click();
	await page.getByRole('link', { name: 'Delete' }).click();
	await page.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(page.getByRole('status')).toContainText('The event is deleted.');
	await expect(entries).toHaveCount(0);
});

for (const { width, height } of [
	{ width: 1280, height: 800 },
	{ width: 375, height: 812 }
]) {
	test(`no accessibility violations, ${width}px wide`, async ({ page }) => {
		await page.setViewportSize({ width, height });
		await open(page, `/calendar?month=${year}-09`);
		await expectAccessible(page);

		const date = `${year}-10-15`;
		await sql`
			insert into event (id, kind, title, subject_type, expected_start, expected_end, actual_start)
			values (${`e-${run}`}, 'custom', ${bloom}, 'yard', ${`${year}-10-03`}, ${`${year}-10-20`},
				${`${year}-10-04`})`;
		for (const status of ['todo', 'done', 'skipped']) {
			await sql`
				insert into task (id, title, notes, due_start, due_end, status, origin, created_at)
				values (${randomUUID()}, ${`A ${status} job with quite a long name ${run}`}, '', ${date},
					${date}, ${status}, 'manual', now())`;
		}
		await open(page, `/calendar?month=${year}-10`);
		await expect(page.getByRole('link', { name: bloom }).first()).toBeVisible();
		await expectAccessible(page);
		await open(page, `/calendar?month=${year}-10&day=${date}`);
		await expectAccessible(page);
		// The current month has today in it, and may have what other specs have made.
		await open(page, '/calendar');
		await expectAccessible(page);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
	});
}
