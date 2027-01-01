import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

async function expectAccessible(page: Page) {
	const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
	expect(results.violations).toEqual([]);
}

test('a mistyped address says so, and leads back to the app', async ({ page }) => {
	const response = await page.goto('/wek');
	expect(response?.status()).toBe(404);
	await expect(page).toHaveTitle('Page not found · Home Turf');
	await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
	await expect(page.getByText('Error 404')).toBeVisible();
	await expectAccessible(page);

	await page.getByRole('link', { name: 'Go to This week' }).click();
	await expect(page).toHaveURL(/\/week$/);
	await expect(page.getByRole('heading', { name: 'This week' })).toBeVisible();
});

test('pages say how browsers may treat them', async ({ page }) => {
	const headers = (await page.goto('/week'))?.headers();
	expect(headers).toMatchObject({
		'x-content-type-options': 'nosniff',
		'referrer-policy': 'same-origin',
		'x-frame-options': 'DENY'
	});
});

test('search engines are asked to stay out', async ({ request }) => {
	const res = await request.get('/robots.txt');
	expect(res.status()).toBe(200);
	expect(await res.text()).toMatch(/^User-agent: \*\nDisallow: \/$/m);
});
