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

/** A point of the zone map, on the screen, that belongs to some other zone than `zone`. */
async function pointOutside(page: Page, zone: string) {
	await page.getByTestId('zone-map').scrollIntoViewIfNeeded();
	return page.getByTestId('zone-map').evaluate((map, zone) => {
		const box = map.getBoundingClientRect();
		for (let y = box.top + 10; y < box.bottom; y += 10) {
			for (let x = box.left + 10; x < box.right; x += 10) {
				const other = document.elementFromPoint(x, y)?.getAttribute('data-zone');
				if (other && other !== zone) return { x, y, zone: other };
			}
		}
		throw new Error('No other zone on the map');
	}, zone);
}

/** A point of the zone map, from its corner, that belongs to `zone`. */
function pointInside(page: Page, zone: string) {
	return page.getByTestId('zone-map').evaluate((map, zone) => {
		const box = map.getBoundingClientRect();
		for (let y = 10; y < box.height; y += 5) {
			for (let x = 10; x < box.width; x += 5) {
				const found = document.elementFromPoint(box.left + x, box.top + y);
				if (found?.getAttribute('data-zone') === zone) return { x, y };
			}
		}
		throw new Error(`No zone ${zone} on the map`);
	}, zone);
}

test('the zone map suggests the zone at the yard, and a click on it chooses', async ({ page }) => {
	await page.context().addCookies(session);
	await page.goto('/setup/yard');
	await page.waitForLoadState('networkidle');
	const select = page.getByLabel('USDA hardiness zone');
	await expect(select).toHaveValue('');

	await searchFor(page, 'Columbia');
	await page.getByRole('button', { name: /^Columbia, South Carolina/ }).click();
	await expect(select).toHaveValue('8b');
	await expect(page.getByText('Chosen zone: 8b')).toBeVisible();
	const disclaimer = page.getByText('This is not the official USDA Plant Hardiness');
	await expect(disclaimer).toBeVisible();
	await expect(disclaimer).toHaveCSS('font-size', '16px');

	const other = await pointOutside(page, '8b');
	await page.mouse.click(other.x, other.y);
	await expect(select).toHaveValue(other.zone);
	await expect(page.getByText(`Chosen zone: ${other.zone}`)).toBeVisible();
	await expect(page.getByText('At your yard: zone 8b')).toBeVisible();

	// And the other way round: the list moves the map's outline.
	await select.selectOption('3a');
	await expect(page.getByText('Chosen zone: 3a')).toBeVisible();

	const wholeCountry = page.getByRole('button', { name: 'Show whole country' });
	await wholeCountry.click();
	await expect(page.getByRole('button', { name: 'Zoom to your yard' })).toBeVisible();
	await expect(select).toHaveValue('3a');
	await expectAccessible(page);
});

test('without the map data, the list alone chooses the zone', async ({ page }) => {
	await page.context().addCookies(session);
	await page.route('**/geo/phz-2023.topo.json', (route) => route.abort());
	await page.goto('/setup/yard');
	await expect(page.getByText('The zone map could not be loaded.')).toBeVisible();
	await page.getByLabel('USDA hardiness zone').selectOption('8b');
	await expect(page.getByLabel('USDA hardiness zone')).toHaveValue('8b');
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

test('the new yard soon has a soil temperature', async ({ page }) => {
	await page.context().addCookies(session);
	// Saving the yard queued the job that fetches it, which is picked up within a few seconds.
	await expect(async () => {
		await page.goto('/week');
		await expect(page.getByRole('banner')).toContainText('Soil 58°F', { timeout: 500 });
	}).toPass({ timeout: 15_000 });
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

// The rest work on the saved yard, with a zone the map would not suggest for it.

/** The yard's settings, once the map has its data and has had its say about the zone. */
async function openSettings(page: Page) {
	await page.context().addCookies(session);
	await page.goto('/settings/yard');
	await expect(page.getByTestId('zone-map')).toBeVisible();
}

test('a saved zone that differs from the map is kept, until the yard moves', async ({ page }) => {
	await openSettings(page);
	const select = page.getByLabel('USDA hardiness zone');
	await select.selectOption('7a');
	await page.getByRole('button', { name: 'Save yard' }).click();
	await expect(page.getByText('Yard saved.')).toBeVisible();

	await openSettings(page);
	await expect(page.getByText('At your yard: zone 8b')).toBeVisible();
	await expect(select).toHaveValue('7a');
	await expect(
		page.getByRole('link', { name: /PRISM Group, Oregon State University/ })
	).toHaveAttribute('href', 'https://prism.oregonstate.edu');
	await expect(page.getByText('accessed 31 Dec 2026')).toBeVisible();

	// The stub's Columbia is a little way from the typed one, so this moves the yard.
	await searchFor(page, 'Columbia');
	await page.getByRole('button', { name: /^Columbia, South Carolina/ }).click();
	await expect(select).toHaveValue('8b');
});

test('a zone chosen while the map is loading is not replaced', async ({ page }) => {
	let release = () => {};
	const held = new Promise<void>((resolve) => (release = resolve));
	await page.route('**/geo/phz-2023.topo.json', async (route) => {
		await held;
		await route.continue();
	});
	await page.context().addCookies(session);
	await page.goto('/settings/yard');
	await page.waitForLoadState('domcontentloaded');
	await expect(page.getByText('Loading the zone map…')).toBeVisible();

	await searchFor(page, 'Columbia');
	await page.getByRole('button', { name: /^Columbia, South Carolina/ }).click();
	await expect(page.getByText('34.00, -81.03')).toBeVisible();
	const select = page.getByLabel('USDA hardiness zone');
	await select.selectOption('9a');
	release();
	await expect(page.getByText('At your yard: zone 8b')).toBeVisible();
	await expect(select).toHaveValue('9a');
});

test('typed coordinates are read once typing stops, and offshore ones leave no zone', async ({
	page
}) => {
	await page.clock.install();
	await openSettings(page);
	const select = page.getByLabel('USDA hardiness zone');
	const latitude = page.getByLabel('Latitude');
	const longitude = page.getByLabel('Longitude');
	await searchFor(page, 'unavailable');
	await page.clock.pauseAt(Date.now() + 60_000);

	// Leaving a field reads it: these are near Miami.
	await latitude.fill('25.80');
	await longitude.fill('-80.30');
	await longitude.blur();
	await expect(select).toHaveValue('11a');

	// Nothing is read in the middle of typing, nor from half a number.
	await longitude.fill('');
	await longitude.pressSequentially('-60');
	await expect(select).toHaveValue('11a');
	await page.clock.runFor(2000);
	await expect(select).toHaveValue('');
	await expect(page.getByText('No zone chosen yet')).toBeVisible();

	// A pause reads it too.
	await longitude.fill('-80.30');
	await expect(select).toHaveValue('');
	await page.clock.runFor(2000);
	await expect(select).toHaveValue('11a');

	// Clicked on the map, the zone it suggested is the person's own pick, which going offshore keeps.
	await page.getByTestId('zone-map').scrollIntoViewIfNeeded();
	await page.getByTestId('zone-map').click({ position: await pointInside(page, '11a') });
	await longitude.fill('-60');
	await page.clock.runFor(2000);
	await expect(page.getByText('At your yard: zone')).toHaveCount(0);
	await expect(select).toHaveValue('11a');
});
