import { randomUUID } from 'node:crypto';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import postgres from 'postgres';
import { addDays, todayInZone } from '../src/lib/dates';
import { databaseUrls } from './database';
import { ownerSession } from './helpers';

// Other specs use the same install, so these look only at an area, an event and tasks of their own.
const run = randomUUID().slice(0, 8);
const area = { id: `week-${run}`, name: `Test bed ${run}` };
const bloom = { id: `bloom-${run}`, title: `Camellia bloom ${run}` };
const today = todayInZone(new Date(), 'America/New_York');

const sql = postgres(databaseUrls.shared, { max: 1 });

test.beforeAll(async () => {
	await sql`insert into area (id, name, kind, notes) values (${area.id}, ${area.name}, 'bed', '')`;
	await sql`
		insert into event (id, kind, title, subject_type, expected_start, expected_end)
		values (${bloom.id}, 'custom', ${bloom.title}, 'yard', ${addDays(today, -10)}, ${addDays(today, 5)})`;
});
test.afterEach(async () => {
	await sql`delete from task where area_id = ${area.id}`;
	await sql`
		update event
		set expected_start = ${addDays(today, -10)}, expected_end = ${addDays(today, 5)},
			actual_start = null, actual_end = null
		where id = ${bloom.id}`;
});
test.afterAll(async () => {
	await sql`delete from event where id = ${bloom.id}`;
	await sql`delete from area where id = ${area.id}`;
	await sql.end();
});

/** Puts a task in the test's area, without going through the form. */
async function seed(title: string, dueStart: string, dueEnd = dueStart) {
	const id = randomUUID();
	await sql`
		insert into task (id, title, notes, area_id, due_start, due_end, status, origin, created_at)
		values (${id}, ${title}, '', ${area.id}, ${dueStart}, ${dueEnd}, 'todo', 'manual', now())`;
	return id;
}

const address = `/week?area=${area.id}`;
const row = (page: Page, title: string) =>
	page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: title }) });
const openList = (page: Page, name: string) =>
	page.getByRole('navigation', { name: 'Lists' }).getByRole('link', { name }).click();

async function open(page: Page, path = address) {
	await page.goto(path);
	await page.waitForLoadState('networkidle');
}

async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
}

test('a task due today is added, done and reopened', async ({ page }) => {
	await open(page);
	await page.getByRole('link', { name: 'Add a task' }).click();
	const title = page.getByLabel('Title');
	await expect(title).toBeFocused();

	await page.getByRole('button', { name: 'Add task' }).click();
	await expect(title).toHaveAccessibleDescription('Enter a title.');
	await expect(title).toBeFocused();
	await expectAccessible(page);

	await title.fill('Mulch the roses');
	await page.getByLabel('End').fill(addDays(today, -1));
	await page.getByRole('button', { name: 'Add task' }).click();
	await expect(page.getByLabel('End')).toHaveAccessibleDescription(
		"The end can't be before the start."
	);
	// What was typed is still there.
	await expect(title).toHaveValue('Mulch the roses');
	await expect(page.getByLabel('End')).toHaveValue(addDays(today, -1));

	await expect(page.getByLabel('Area', { exact: true })).toHaveValue(area.id);
	await page.getByLabel('Start').fill(today);
	await page.getByLabel('End').fill(today);
	await page.getByRole('button', { name: 'Add task' }).click();

	await expect(page.getByRole('status')).toContainText('“Mulch the roses” is saved');
	await expect(row(page, 'Mulch the roses')).toContainText('today');
	await expect(row(page, 'Mulch the roses')).toContainText(area.name);
	await expect(page.getByRole('link', { name: 'Due now 1' })).toBeVisible();
	await expectAccessible(page);

	await row(page, 'Mulch the roses').getByRole('button', { name: 'Done' }).click();
	await expect(page.getByText('Nothing due. Enjoy the yard.')).toBeVisible();
	await expect(page.getByRole('status')).toContainText('“Mulch the roses” is done.');
	await expect(page.getByRole('heading', { name: 'Due now' })).toBeFocused();
	await expect(page.getByRole('link', { name: 'Due now 0' })).toBeVisible();
	await expectAccessible(page);

	await openList(page, 'Done');
	await expect(row(page, 'Mulch the roses')).toContainText('Done today');
	await expectAccessible(page);
	await row(page, 'Mulch the roses').getByRole('button', { name: 'Reopen' }).click();
	await expect(row(page, 'Mulch the roses')).toHaveCount(0);
	await openList(page, 'Due now');
	await expect(row(page, 'Mulch the roses')).toBeVisible();
});

test('a task that follows an event moves when the event finishes', async ({ page }) => {
	await open(page, `${address}&add=1`);
	await page.getByLabel('Title').fill('Trim the camellia');
	await page.getByLabel('After an event').check();
	await expect(page.getByLabel('Start')).toBeHidden();
	await page.getByLabel('Event', { exact: true }).selectOption(bloom.id);
	await page.getByLabel('Days to do it in').fill('1');
	const expected = new Intl.DateTimeFormat('en-US', {
		month: 'short',
		day: 'numeric',
		timeZone: 'UTC'
	}).format(new Date(addDays(today, 5)));
	await expect(page.getByText(`Due ${expected}`)).toBeVisible();
	await expectAccessible(page);
	await page.getByRole('button', { name: 'Add task' }).click();
	await expect(page.getByRole('status')).toContainText('is saved');

	await openList(page, 'Coming up');
	await expect(row(page, 'Trim the camellia')).toBeVisible();

	const card = page.getByRole('article', { name: bloom.title });
	// It cannot have finished before it started, which it is expected to have done ten days ago.
	await card.getByText('On another date').click();
	await card.getByLabel('Date').fill(addDays(today, -20));
	await card.getByLabel('Finished').check();
	await card.getByRole('button', { name: 'Save date' }).click();
	await expect(card.getByLabel('Date')).toHaveAccessibleDescription(
		/The end can't be before the start date/
	);
	await expectAccessible(page);

	await card.getByRole('button', { name: 'Finished today' }).click();
	await expect(card).toContainText('Finished today');
	await expect(row(page, 'Trim the camellia')).toHaveCount(0);
	await openList(page, 'Due now');
	await expect(row(page, 'Trim the camellia')).toContainText('today');

	// With nothing left to confirm the card stays, whatever else is done, so that it can be undone.
	await card.getByRole('button', { name: 'Started today' }).click();
	await expect(card.getByRole('button', { name: /^Undo/ })).toHaveCount(2);
	await row(page, 'Trim the camellia').getByRole('button', { name: 'Done' }).click();
	await expect(page.getByRole('status')).toContainText('“Trim the camellia” is done.');
	await expect(card.getByRole('button', { name: /^Undo/ })).toHaveCount(2);
	await openList(page, 'Done');
	await row(page, 'Trim the camellia').getByRole('button', { name: 'Reopen' }).click();
	await page.reload();
	await openList(page, 'Due now');
	await card.getByRole('button', { name: 'Undo finished' }).click();
	await expect(card.getByRole('button', { name: 'Finished today' })).toBeVisible();
	await expect(row(page, 'Trim the camellia')).toHaveCount(0);
});

test('confirming a date too long ago to list says so, and keeps the keyboard', async ({ page }) => {
	await open(page);
	const card = page.getByRole('article', { name: bloom.title });
	await card.getByRole('button', { name: 'Started today' }).click();
	await expect(card).toBeFocused();
	await expect(page.getByRole('status')).toContainText('Started');
	await card.getByRole('button', { name: 'Undo started' }).click();
	// Wait for the undo to land: the card then closes the date form and takes the keyboard, which
	// would shut a form opened any sooner.
	await expect(card).toBeFocused();
	await card.getByText('On another date').click();
	await card.getByLabel('Finished').check();
	await card.getByLabel('Date').fill(addDays(today, -9));
	await card.getByRole('button', { name: 'Save date' }).click();
	await expect(card).toHaveCount(0);
	await expect(page.getByRole('status')).toContainText(`“${bloom.title}” is saved.`);
	await expect(page.getByRole('heading', { name: 'Happening around now' })).toBeFocused();
});

test('a refused change says why', async ({ page }) => {
	const late = await seed('Weed', today);
	const other = await seed('Stake', today);
	// Confirmed as over before it was expected to start, so its start cannot be cleared first.
	await sql`
		update event
		set expected_start = ${addDays(today, 3)},
			actual_start = ${addDays(today, -5)}, actual_end = ${addDays(today, -4)}
		where id = ${bloom.id}`;
	await open(page);
	const card = page.getByRole('article', { name: bloom.title });
	await card.getByRole('button', { name: 'Undo started' }).click();
	await expect(card.getByRole('alert')).toContainText("The start can't be after the end date");
	await expect(card.getByRole('button', { name: /^Undo/ })).toHaveCount(2);

	// Done on another device while this page was open.
	await sql`update task set status = 'done', completed_on = ${today} where id = ${late}`;
	await row(page, 'Weed').getByRole('button', { name: 'Done' }).click();
	await expect(page.getByRole('alert')).toHaveText('That task is already done.');
	await expect(row(page, 'Weed')).toHaveCount(0);
	await expectAccessible(page);

	await page.getByRole('button', { name: 'More for Stake' }).click();
	await page.getByRole('menuitem', { name: 'Reschedule' }).click();
	await expect(row(page, 'Stake').getByLabel('Start')).toBeFocused();
	await sql`update task set status = 'skipped' where id = ${other}`;
	await row(page, 'Stake').getByRole('button', { name: 'Reschedule' }).click();
	await expect(page.getByRole('alert')).toHaveText('That task is already skipped.');
	await expect(row(page, 'Stake')).toHaveCount(0);
});

test('a refused edit is not lost, and a task that is gone just closes', async ({ page }) => {
	const id = await seed('Weed', today);
	const post = (fields: Record<string, string>) =>
		page.request.post(`${address}&task=${id}&open=edit&/update`, {
			form: { id, title: 'Weed again', notes: '', areaId: 'no-such-area', ...fields },
			headers: { origin: 'http://localhost:4173', accept: 'text/html' }
		});
	const refused = await post({});
	expect(refused.status()).toBe(404);
	expect(await refused.text()).toContain('There is no such area.');

	const gone = await post({ id: 'no-such-task', areaId: area.id });
	expect(gone.status()).toBe(200);
	expect(gone.url()).not.toContain('open=edit');
});

test('Enter in the date of a span confirms neither end', async ({ page }) => {
	await open(page);
	const card = page.getByRole('article', { name: bloom.title });
	await card.getByText('On another date').click();
	await card.getByLabel('Date').press('Enter');
	await expect(card.getByRole('alert')).toHaveText('Choose what to confirm.');
	await expect(card.getByRole('group', { name: 'What happened' })).toHaveAccessibleDescription(
		'Choose what to confirm.'
	);
	await expectAccessible(page);

	await card.getByLabel('Finished').check();
	await card.getByLabel('Date').press('Enter');
	await expect(card).toContainText('Finished today');
	await expect(card.getByRole('button', { name: /^Undo/ })).toHaveCount(1);
	// Only the start is left, so the date can only be for that.
	await card.getByText('On another date').click();
	await card.getByLabel('Date').fill(addDays(today, -1));
	await card.getByRole('button', { name: 'Started then' }).click();
	await expect(card.getByRole('button', { name: /^Undo/ })).toHaveCount(2);
});

test('the menu skips, reschedules, edits and deletes', async ({ page }) => {
	await seed('Weed', addDays(today, -4), addDays(today, -3));
	await seed('Stake', today);
	await open(page);
	await expect(row(page, 'Weed')).toContainText('overdue by 3 days');
	await expect(page.getByText('2 things to do, 1 overdue')).toBeVisible();

	const menu = (title: string) => page.getByRole('button', { name: `More for ${title}` });
	const choose = async (title: string, item: string) => {
		await menu(title).press('Enter');
		await page.getByRole('menuitem', { name: item }).press('Enter');
	};

	await choose('Weed', 'Reschedule');
	const weed = row(page, 'Weed');
	await expect(weed.getByLabel('Start')).toBeFocused();
	await weed.getByLabel('End').fill(addDays(today, -9));
	await weed.getByRole('button', { name: 'Reschedule' }).click();
	await expect(weed.getByLabel('End')).toHaveAccessibleDescription(
		"The end can't be before the start."
	);
	await expectAccessible(page);
	await weed.getByRole('link', { name: 'Cancel' }).click();
	await expect(weed.getByLabel('End')).toHaveCount(0);
	await expect(menu('Weed')).toBeFocused();

	await choose('Weed', 'Reschedule');
	await weed.getByLabel('Start').fill(today);
	await weed.getByLabel('End').fill(addDays(today, 1));
	await weed.getByRole('button', { name: 'Reschedule' }).click();
	await expect(weed).toContainText('until tomorrow');
	await expect(menu('Weed')).toBeFocused();

	await choose('Weed', 'Edit');
	await expect(weed.getByLabel('Title')).toBeFocused();
	await weed.getByLabel('Title').fill('Weed by hand');
	await weed.getByLabel('Notes').fill('Get the roots.');
	await weed.getByRole('button', { name: 'Save' }).click();
	await expect(row(page, 'Weed by hand')).toContainText('Get the roots.');

	await choose('Weed by hand', 'Delete');
	await expect(page.getByRole('link', { name: 'Cancel' })).toBeFocused();
	await expectAccessible(page);
	await page.getByRole('button', { name: 'Yes, delete Weed by hand' }).click();
	await expect(row(page, 'Weed by hand')).toHaveCount(0);

	await choose('Stake', 'Skip');
	await expect(page.getByText('Nothing due. Enjoy the yard.')).toBeVisible();
	await openList(page, 'Done');
	await expect(row(page, 'Stake')).toContainText('Skipped');
});

test('everything works without JavaScript', async ({ browser }) => {
	const context = await browser.newContext({
		storageState: ownerSession,
		javaScriptEnabled: false
	});
	const page = await context.newPage();
	await page.goto(`${address}&add=1`);
	await page.getByLabel('Title').fill('Rake');
	await page.getByLabel('Title').press('Enter');
	await expect(row(page, 'Rake')).toBeVisible();

	await page.getByRole('link', { name: 'Add a task' }).click();
	await page.getByLabel('After an event').check();
	await page.getByLabel('Event', { exact: true }).selectOption(bloom.id);
	await page.getByLabel('Days after').fill('-30');
	await page.getByRole('button', { name: 'Show the due dates' }).click();
	await expect(page.getByText(/^Due .+ to .+\.$/)).toBeVisible();
	// What was chosen is still there. Only the title was missing.
	await page.getByRole('button', { name: 'Add task' }).click();
	await expect(page.getByLabel('Title')).toHaveAccessibleDescription('Enter a title.');
	await expect(page.getByLabel('Days after')).toHaveValue('-30');
	await page.getByLabel('Title').fill('Feed');
	await page.getByRole('button', { name: 'Add task' }).click();

	const feed = row(page, 'Feed');
	await expect(feed).toContainText('overdue by 19 days');
	await feed.getByRole('link', { name: 'Reschedule' }).click();
	await feed.getByLabel('Start').fill(today);
	await feed.getByLabel('End').fill(today);
	await feed.getByRole('button', { name: 'Reschedule' }).click();
	await expect(feed).toContainText('Rescheduled by hand');
	await feed.getByRole('button', { name: 'Skip' }).click();
	await expect(feed).toHaveCount(0);

	await openList(page, 'Done');
	await feed.getByRole('button', { name: 'Reopen' }).click();
	await openList(page, 'Due now');
	await feed.getByRole('link', { name: 'Delete' }).click();
	await feed.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(feed).toHaveCount(0);

	const card = page.getByRole('article', { name: bloom.title });
	await card.getByRole('button', { name: 'Started today' }).click();
	await card.getByRole('button', { name: 'Undo started' }).click();
	await expect(card.getByRole('button', { name: 'Started today' })).toBeVisible();
	await context.close();
});

test('the lists are brought up to date when the app is looked at again', async ({ page }) => {
	await open(page, `${address}&add=1`);
	await page.getByLabel('Title').fill('Half typed');
	await seed('Added elsewhere', today);
	await expect(page.getByRole('link', { name: 'Due now 0' })).toBeVisible();
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await expect(page.getByRole('link', { name: 'Due now 1' })).toBeVisible();
	// What was being typed is left alone.
	await expect(page.getByLabel('Title')).toHaveValue('Half typed');
});

test('an address with ids that are not there shows the plain list', async ({ page }) => {
	const res = await page.goto('/week?area=%00&saved=%00&task=x&open=edit&list=x');
	expect(res?.status()).toBe(200);
	await expect(page.getByRole('heading', { name: 'Due now' })).toBeVisible();
});

for (const { width, height } of [
	{ width: 1280, height: 800 },
	{ width: 375, height: 812 }
]) {
	test(`no accessibility violations, ${width}px wide`, async ({ page }) => {
		await page.setViewportSize({ width, height });
		await open(page);
		await expect(page.getByText('Nothing due. Enjoy the yard.')).toBeVisible();
		await expectAccessible(page);

		await seed('Late', addDays(today, -4));
		await seed('A job with a name long enough to need more than the one line', today);
		await open(page);
		await expect(row(page, 'Late')).toBeVisible();
		await expectAccessible(page);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

		await open(page, `${address}&add=1`);
		await expectAccessible(page);
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
	});
}
