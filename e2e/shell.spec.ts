import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test.beforeEach(({ page }) => signIn(page));

test('desktop shows launcher beside the window', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/week');
	await expect(page.getByRole('navigation', { name: 'Tools' }).getByRole('link')).toHaveText([
		'This week',
		'Calendar',
		'Settings'
	]);
	await expect(page.getByRole('heading', { name: 'This week' })).toBeVisible();
});

test('phone opens a tool full screen with a way home', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 812 });
	await page.goto('/week');
	await expect(page.getByRole('navigation', { name: 'Tools' })).toBeHidden();
	await page.getByRole('link', { name: 'Home' }).click();
	await expect(page).toHaveURL(/\/home$/);
});

test('phone home screen opens a tool', async ({ page }) => {
	await page.setViewportSize({ width: 375, height: 812 });
	await page.goto('/home');
	await page.getByRole('link', { name: 'This week' }).click();
	await expect(page).toHaveURL(/\/week$/);
});

test('the root address opens this week', async ({ page }) => {
	await page.goto('/');
	await expect(page).toHaveURL(/\/week$/);
});

for (const { path, width, height } of [
	{ path: '/week', width: 1280, height: 800 },
	{ path: '/week', width: 375, height: 812 },
	{ path: '/home', width: 375, height: 812 }
]) {
	test(`no accessibility violations at ${path}, ${width}px wide`, async ({ page }) => {
		await page.setViewportSize({ width, height });
		await page.goto(path);
		const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
		expect(results.violations).toEqual([]);
	});
}
