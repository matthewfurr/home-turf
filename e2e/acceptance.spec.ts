import { expect, test, type Page } from '@playwright/test';
import { addDays, formatDate, formatLongDate, todayInZone } from '../src/lib/dates';
import { owner, pickDate } from './helpers';

// The foundation's definition of done (section 8 of the design), on an install of its own that
// starts with nothing in it. The place search and the weather service are the stub.

const member = { name: 'Jo', email: 'jo@example.com', password: 'correct horse' };
const area = 'Camellia border';
const bloom = 'Camellia bloom';
const job = 'Prune the camellia';

async function createAccount(page: Page, who: typeof owner) {
	await page.getByLabel('Name').fill(who.name);
	await page.getByLabel('Email').fill(who.email);
	await page.getByLabel('Password').fill(who.password);
	await page.getByRole('button', { name: 'Create account' }).click();
}

/** Clicks the zone map somewhere that is not in `zone`, and gives the zone that was clicked. */
async function clickAnotherZone(page: Page, zone: string): Promise<string> {
	const map = page.getByTestId('zone-map');
	await map.scrollIntoViewIfNeeded();
	const point = await map.evaluate((element, zone) => {
		const box = element.getBoundingClientRect();
		for (let y = box.top + 10; y < box.bottom; y += 10) {
			for (let x = box.left + 10; x < box.right; x += 10) {
				const other = document.elementFromPoint(x, y)?.getAttribute('data-zone');
				if (other && other !== zone) return { x, y, zone: other };
			}
		}
		throw new Error('No other zone on the map');
	}, zone);
	await page.mouse.click(point.x, point.y);
	return point.zone;
}

const row = (page: Page, title: string) =>
	page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: title }) });
const openList = (page: Page, name: string) =>
	page.getByRole('navigation', { name: 'Lists' }).getByRole('link', { name }).click();
const openTool = (page: Page, name: string) =>
	page.getByRole('navigation', { name: 'Tools' }).getByRole('link', { name }).click();
/** The link of a day in the month grid. Whole, or 'March 2' would be found in 'March 23' too. */
const dayLink = (page: Page, date: string, today: string) =>
	page.getByRole('link', { name: new RegExp(`^${formatLongDate(date, today)}\\b`) });

test('a new install, from the owner to a finished task read back over the API', async ({
	page,
	browser,
	request
}) => {
	test.setTimeout(60_000); // A whole first day's use of the app, in one flow.
	const today = todayInZone(new Date(), 'America/New_York');
	const bloomEnd = addDays(today, 10);

	// The owner creates the account and sets up the yard.
	await page.goto('/');
	await expect(page).toHaveURL(/\/setup$/);
	await createAccount(page, owner);
	await expect(page).toHaveURL(/\/setup\/yard$/);
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Yard name').fill('Home');
	await page.getByLabel('Town or ZIP code').fill('Columbia');
	await page.getByRole('button', { name: 'Search' }).click();
	await page.getByRole('button', { name: /^Columbia, South Carolina/ }).click();
	// The map suggests the zone at the yard. A click on it chooses another.
	await expect(page.getByText('Chosen zone: 8b')).toBeVisible();
	const zone = await clickAnotherZone(page, '8b');
	await expect(page.getByText(`Chosen zone: ${zone}`)).toBeVisible();
	await pickDate(page, 'Average last spring frost', 'March', 20);
	await pickDate(page, 'Average first fall frost', 'November', 10);
	await page.getByRole('button', { name: 'Save yard' }).click();
	await expect(page).toHaveURL(/\/week$/);
	await expect(page.getByRole('banner').getByText(`Zone ${zone}`)).toBeVisible();

	// The owner invites someone, who accepts in a browser of their own.
	await page.goto('/settings/accounts');
	await page.getByRole('button', { name: 'Create invite link' }).click();
	const link = await page.getByLabel('Invite link').inputValue();

	const context = await browser.newContext();
	const jo = await context.newPage();
	await jo.goto(link);
	await createAccount(jo, member);
	await expect(jo).toHaveURL(/\/week$/);

	// The member adds an area.
	await jo.goto('/settings/areas');
	await jo.waitForLoadState('networkidle');
	const addArea = jo.getByRole('region', { name: 'Add an area' });
	await addArea.getByLabel('Name').fill(area);
	await addArea.getByLabel('Kind').selectOption('planting');
	await addArea.getByRole('button', { name: 'Add area' }).click();
	await expect(jo.getByRole('listitem').filter({ hasText: area })).toBeVisible();

	// Then an event about it, from the Calendar.
	await openTool(jo, 'Calendar');
	await dayLink(jo, today, today).click();
	await jo.getByRole('link', { name: 'Add an event' }).click();
	await jo.getByLabel('Title').fill(bloom);
	await jo.getByLabel('About').selectOption({ label: area });
	await jo.getByLabel('Longer').check();
	await jo.getByRole('textbox', { name: 'Start' }).fill(addDays(today, -3));
	await jo.getByLabel('End', { exact: true }).fill(bloomEnd);
	await jo.getByRole('button', { name: 'Add event' }).click();
	await expect(jo.getByRole('status')).toContainText(`“${bloom}” is saved`);

	// Then a task that follows the end of the event, from This Week.
	await openTool(jo, 'This Week');
	await jo.getByRole('link', { name: 'Add a task' }).click();
	await jo.getByLabel('Title').fill(job);
	await jo.getByLabel('Area', { exact: true }).selectOption({ label: area });
	await jo.getByLabel('After an event').check();
	// By its title: a frost date can be in the list too, and ahead of it.
	const events = jo.getByLabel('Event', { exact: true });
	const choice = await events.locator('option', { hasText: bloom }).getAttribute('value');
	await events.selectOption(choice);
	await jo.getByLabel('Count from').selectOption('end');
	await jo.getByRole('button', { name: 'Add task' }).click();
	await expect(jo.getByRole('status')).toContainText(`“${job}” is saved`);

	// The task is in This Week, due when the bloom is expected to end, and the event is in Calendar.
	await openList(jo, 'Coming up');
	// Whole, or 'Jan 1' would be found in 'Jan 10' too.
	await expect(row(jo, job)).toContainText(new RegExp(`${formatDate(bloomEnd, today)}(?!\\d)`));
	await openTool(jo, 'Calendar');
	await expect(jo.getByRole('table').getByRole('link', { name: bloom }).first()).toBeVisible();
	// The task is there too, on its first day, which can be in next month.
	await jo.goto(`/calendar?month=${bloomEnd.slice(0, 7)}`);
	const dueDay = jo.getByRole('cell').filter({ has: dayLink(jo, bloomEnd, today) });
	await expect(dueDay.getByRole('link', { name: job })).toBeVisible();

	// Confirming that it finished today brings the task forward.
	await openTool(jo, 'This Week');
	const card = jo.getByRole('article', { name: bloom });
	await card.getByRole('button', { name: 'Finished today' }).click();
	// Only a confirmed edge can be undone. The button that was clicked reads 'Finished today' itself.
	await expect(card.getByRole('button', { name: 'Undo finished' })).toBeVisible();
	await expect(row(jo, job)).toContainText(/until \w+day/i);

	// Done, it moves to Done.
	await row(jo, job).getByRole('button', { name: 'Done' }).click();
	await expect(row(jo, job)).toHaveCount(0);
	await openList(jo, 'Done');
	await expect(row(jo, job)).toContainText('Done today');
	await context.close();

	// The owner makes an API key, and reads the same things with it.
	await page.goto('/settings/api-keys');
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Name', { exact: true }).fill('Acceptance');
	await page.getByRole('button', { name: 'Create key' }).click();
	const key = await page.getByLabel('API key', { exact: true }).inputValue();
	const read = async <T>(path: string): Promise<T> => {
		const res = await request.get(`/api/v1/${path}`, {
			headers: { authorization: `Bearer ${key}` }
		});
		expect(res.status(), path).toBe(200);
		return ((await res.json()) as { data: T }).data;
	};

	const tasks = await read<{ id: string; title: string }[]>('tasks?status=done');
	expect(tasks).toMatchObject([{ title: job, status: 'done', completedOn: today }]);

	// Saving the yard queued the job that fetches these. The stub reads 14.5°C.
	await expect
		.poll(
			async () =>
				read<unknown[]>(`soil-readings?from=${addDays(today, -10)}&to=${addDays(today, 1)}`),
			{ timeout: 15_000 }
		)
		.toContainEqual(expect.objectContaining({ meanC: 14.5, minC: 14.5, maxC: 14.5 }));

	// The top bar reads it when a page loads.
	await page.goto('/week');
	await expect(page.getByRole('banner')).toContainText('Soil 58°F');

	expect(await read(`log?taskId=${tasks[0].id}`)).toMatchObject([
		{ taskTitle: job, action: 'done', actorType: 'user', actorName: member.name }
	]);
});
