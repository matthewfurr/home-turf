import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type APIRequestContext } from '@playwright/test';

// The yard here is the one every spec shares, so these only read it: nothing is saved.

// What a browser sends with a plain form post.
const formHeaders = { origin: 'http://localhost:4173', accept: 'text/html' };

const columbia = {
	name: 'Columbia',
	admin1: 'South Carolina',
	latitude: 34.0007,
	longitude: -81.0348,
	timeZone: 'America/New_York'
};

const file = { name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('x') };

async function expectRefused(
	request: APIRequestContext,
	action: 'pick' | 'search',
	cases: Record<string, Parameters<APIRequestContext['post']>[1]>
) {
	for (const [what, options] of Object.entries(cases)) {
		const res = await request.post(`/settings/yard?/${action}`, {
			...options,
			headers: { ...formHeaders, ...options?.headers }
		});
		expect(res.status(), what).toBe(422);
		expect(await res.text(), what).toContain(
			action === 'pick'
				? 'That place could not be used. Search again.'
				: 'Type a town name or ZIP code.'
		);
	}
}

test('a forged or broken place is refused', async ({ request }) => {
	const place = (value: unknown) => ({ form: { place: JSON.stringify(value) } });

	await expectRefused(request, 'pick', {
		'no place': { form: { name: 'Home' } },
		'not JSON': { form: { place: '{' } },
		'not an object': place(null),
		'a latitude off the globe': place({ ...columbia, latitude: 91 }),
		'a longitude off the globe': place({ ...columbia, longitude: -181 }),
		'a longitude that is text': place({ ...columbia, longitude: 'west' }),
		'a made-up time zone': place({ ...columbia, timeZone: 'Mars/Olympus' }),
		'an endless name': place({ ...columbia, name: 'x'.repeat(121) }),
		'a name too long with its state': place({ ...columbia, name: 'x'.repeat(110) }),
		'a file': { multipart: { place: file } },
		'a broken body': {
			data: 'nonsense',
			headers: { 'content-type': 'multipart/form-data; boundary=x' }
		}
	});
});

test('a forged or broken search is refused', async ({ request }) => {
	await expectRefused(request, 'search', {
		'no query': { form: { name: 'Home' } },
		'a blank query': { form: { query: '  ' } },
		'an endless query': { form: { query: 'x'.repeat(121) } },
		'a file': { multipart: { query: file } },
		'a broken body': {
			data: 'nonsense',
			headers: { 'content-type': 'multipart/form-data; boundary=x' }
		}
	});
});

test('a broken save is refused', async ({ request }) => {
	const res = await request.post('/settings/yard?/save', {
		data: 'nonsense',
		headers: { ...formHeaders, 'content-type': 'multipart/form-data; boundary=x' }
	});
	expect(res.status()).toBe(422);
});

test('a search that is under way cannot be sent again', async ({ page }) => {
	let searches = 0;
	let answer = () => {};
	const held = new Promise<void>((resolve) => (answer = resolve));
	await page.route('**/settings/yard?/search', async (route) => {
		searches++;
		await held;
		await route.continue();
	});
	await page.goto('/settings/yard');
	await page.waitForLoadState('networkidle');

	const query = page.getByLabel('Town or ZIP code');
	await query.fill('Columbia');
	await query.press('Enter');
	const button = page.getByRole('button', { name: 'Searching' });
	await expect(button).toHaveAttribute('aria-disabled', 'true');
	await query.press('Enter');
	await query.press('Enter');
	answer();
	await expect(page.getByRole('button', { name: 'Search', exact: true })).toBeEnabled();
	await expect(page.getByText('Location data based on GeoNames')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Place search by Open-Meteo.com' })).toHaveAttribute(
		'href',
		'https://open-meteo.com/'
	);
	expect(searches).toBe(1);
});

test('the saved yard is shown', async ({ page }) => {
	await page.goto('/settings/yard');
	await expect(page.getByLabel('Yard name')).toHaveValue('Home');
	await expect(page.getByText('Columbia, South Carolina', { exact: true })).toBeVisible();
	await expect(page.getByLabel('USDA hardiness zone')).toHaveValue('8b');
	await expect(
		page.getByRole('button', { name: 'Average last spring frost' })
	).toHaveAccessibleName('Average last spring frost March 20');
});

test('the calendar works from the keyboard, names no year, and has 29 February', async ({
	page
}) => {
	await page.goto('/settings/yard');
	await page.waitForLoadState('networkidle');

	const trigger = page.getByRole('button', { name: 'Average last spring frost' });
	await trigger.focus();
	await page.keyboard.press('Enter');
	const calendar = page.getByRole('dialog', { name: 'Average last spring frost' });
	await expect(calendar.getByRole('button', { name: 'March 20', exact: true })).toBeFocused();
	await expect(calendar.getByRole('application')).toHaveAccessibleName(
		'Average last spring frost March'
	);
	await expect(calendar.getByRole('heading')).toHaveText('Average last spring frost March');
	await expect(calendar).not.toContainText('2000');
	expect(await calendar.ariaSnapshot()).not.toContain('2000');
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);

	// Twenty days back is the end of February, which in this calendar has 29 days.
	await page.keyboard.press('ArrowUp');
	await page.keyboard.press('ArrowUp');
	for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft');
	await expect(calendar.getByRole('button', { name: 'February 29', exact: true })).toBeFocused();
	await expect(calendar.getByRole('heading')).toHaveText('Average last spring frost February');
	await page.keyboard.press('Enter');
	await expect(calendar).toBeHidden();
	await expect(trigger).toHaveAccessibleName('Average last spring frost February 29');
	await expect(trigger).toBeFocused();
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

	await field.fill(key);
	await save.click();
	await expect(set).toBeVisible();
	await expect(field).toHaveValue('');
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
