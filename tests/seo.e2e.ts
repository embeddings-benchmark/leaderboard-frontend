import { expect, test } from '@playwright/test';

test('sitemap lists detail pages under their slug URL', async ({ request }) => {
	const xml = await (await request.get('/sitemap.xml')).text();
	expect(xml).toContain('<loc>https://leaderboard.mteb.org/benchmark/VisualBench-v1</loc>');
	expect(xml).not.toContain('(');
});

test('/benchmarks links benchmarks before hydration, then shows the cards', async ({
	page,
	request
}) => {
	const html = await (await request.get('/benchmarks')).text();
	expect(html).toMatch(/<a href="\/benchmark\/VisualBench-v2">/);

	const problems: string[] = [];
	page.on('console', (m) => {
		if (/hydration/i.test(m.text())) problems.push(m.text());
	});
	page.on('pageerror', (e) => problems.push(e.message));
	await page.goto('/');
	await page.getByRole('link', { name: 'Benchmarks', exact: true }).click();
	await expect(page.locator('.card-grid article').first()).toBeVisible();
	await page.reload();
	await expect(page.locator('.card-grid article').first()).toBeVisible();
	await expect(page.locator('ul.sr-only')).toHaveCount(0);
	expect(problems).toEqual([]);
});

test('the home page title leads with the brand, other pages end with it', async ({ page }) => {
	await page.goto('/');
	await expect(page).toHaveTitle('MTEB Leaderboard: Embedding Model Rankings');
	await page.goto('/benchmarks');
	await expect(page).toHaveTitle('All benchmarks · MTEB Leaderboard');
});
