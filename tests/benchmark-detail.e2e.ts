import { test, expect } from '@playwright/test';

// Benchmark detail page hero + tab switching. Uses the deterministic
// mock benchmark (MTEB(eng, v2)) so the assertions don't depend on a
// live backend.

const BENCH = 'MTEB(eng, v2)';
const SLUG = 'MTEB-eng-v2';
const ALIAS = 'MTEB(eng)';
const ALIAS_SLUG = encodeURIComponent(ALIAS);
// MTEB(eng, v2) has no language_view, so its perf_language tab is
// hidden — use the multilingual mock for that deep-link test.
const MULTI_SLUG = 'MTEB-Multilingual-v2.1';

test('benchmark detail page loads the hero and the summary tab by default', async ({ page }) => {
	await page.goto(`/benchmark/${SLUG}/`);
	// Hero shows the benchmark name as the page title.
	await expect(page.getByRole('heading', { name: BENCH }).first()).toBeVisible();
	// Summary tab is active by default; SummaryTable has a Model column header.
	await expect(page.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true');
	await expect(page.locator('table thead').first()).toBeVisible();
});

test('tab switching activates the selected tab and updates the URL', async ({ page }) => {
	await page.goto(`/benchmark/${SLUG}/`);

	const perTask = page.getByRole('tab', { name: 'Performance per task' });
	await perTask.click();
	await expect(perTask).toHaveAttribute('aria-selected', 'true');
	await expect(page).toHaveURL(/[?&]tab=perf_task/);

	// Summary tab is implicit (omitted from URL) — clicking it removes ?tab=.
	await page.getByRole('tab', { name: 'Summary' }).click();
	await expect(page).not.toHaveURL(/[?&]tab=/);
});

test('the URL ?tab= param rehydrates the active tab on load', async ({ page }) => {
	await page.goto(`/benchmark/${MULTI_SLUG}/?tab=perf_language`);
	await expect(page.getByRole('tab', { name: 'Performance per language' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
});

test('an unknown ?tab= falls back to Summary and still loads the table', async ({ page }) => {
	// Dropping the bad param from the URL used to throw during hydration
	// (router not ready) and leave the page on its skeleton.
	await page.goto(`/benchmark/${SLUG}/?tab=per_task`);
	await expect(page.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true');
	await expect(page.locator('table.summary-table tbody tr').first()).toBeVisible();
	await expect(page).not.toHaveURL(/[?&]tab=/);
});

test('benchmark links use readable slugs without parens', async ({ page }) => {
	await page.goto('/benchmarks');
	await expect(page.locator(`a[href$="/benchmark/${SLUG}"]`).first()).toBeVisible();
	await expect(page.locator('a[href*="/benchmark/"][href*="("]')).toHaveCount(0);
	await expect(page.locator('a[href*="/benchmark/"][href*="%28"]')).toHaveCount(0);
});

for (const oldPath of ['/benchmark/MTEB(eng%2C%20v2)', '/benchmark/MTEB%28eng%2C%20v2%29']) {
	test(`old link ${oldPath} redirects to the slug and keeps the query`, async ({ page }) => {
		await page.goto(`${oldPath}?tab=perf_task`);
		await expect(page).toHaveURL(new RegExp(`/benchmark/${SLUG}/?\\?tab=perf_task$`));
		await expect(page.getByRole('heading', { name: BENCH }).first()).toBeVisible();
		await expect(page.getByRole('tab', { name: 'Performance per task' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		const ogUrl = await page.locator('meta[property="og:url"]').getAttribute('content');
		expect(ogUrl).toMatch(new RegExp(`/benchmark/${SLUG}\\?tab=perf_task$`));
	});
}

test('benchmark alias route fetches summary with the canonical benchmark name', async ({
	page
}) => {
	const scorePaths: string[] = [];
	page.on('request', (request) => {
		const path = decodeURIComponent(new URL(request.url()).pathname);
		if (path.includes('/scores')) scorePaths.push(path);
	});

	await page.goto(`/benchmark/${ALIAS_SLUG}/`);

	await expect(page.getByRole('heading', { name: BENCH }).first()).toBeVisible();
	await expect(page.locator('table thead').first()).toBeVisible();
	expect(scorePaths).toContain(`/v1/benchmarks/${BENCH}/scores`);
	expect(scorePaths).not.toContain(`/v1/benchmarks/${ALIAS}/scores`);
	// The alias page advertises the canonical slug URL to crawlers.
	await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
		'content',
		new RegExp(`/benchmark/${SLUG}$`)
	);
	await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
		'href',
		`https://leaderboard.mteb.org/benchmark/${SLUG}`
	);
});

test('an older version shows a notice and a version switcher', async ({ page }) => {
	await page.goto('/benchmark/VisualBench-v1/?tab=perf_task');
	const versions = page.getByRole('navigation', { name: 'Versions of VisualBench' });
	await expect(versions.getByRole('link')).toHaveText(['v2', 'v1']);
	await expect(versions.getByRole('link', { name: 'v1' })).toHaveAttribute('aria-current', 'page');
	const latest = page.getByRole('link', { name: 'Go to the latest (v2) →' });
	await expect(latest).toBeVisible();
	await latest.click();
	// Switching keeps the query (the open tab here).
	await expect(page).toHaveURL(/\/benchmark\/VisualBench-v2\/?\?tab=perf_task$/);
	await expect(versions.getByRole('link', { name: 'v2' })).toHaveAttribute('aria-current', 'page');
	// The latest version carries no notice.
	await expect(page.getByText("You're viewing an older version")).toHaveCount(0);
	await versions.getByRole('link', { name: 'v1' }).click();
	await expect(page).toHaveURL(/\/benchmark\/VisualBench-v1\/?\?tab=perf_task$/);
});

test('a long version list folds, keeping the open version', async ({ page }) => {
	await page.goto('/benchmark/VisualMany-v2/');
	const versions = page.getByRole('navigation', { name: 'Versions of VisualMany' });
	await expect(versions.getByRole('link')).toHaveText(['v3.4', 'v3.3', 'v3.2', 'v3.1', 'v2']);
	await expect(versions.getByRole('link', { name: 'v2' })).toHaveAttribute('aria-current', 'page');
	await versions.getByRole('button', { name: '+5 more' }).click();
	await expect(versions.getByRole('link')).toHaveCount(10);
	await versions.getByRole('button', { name: 'Show fewer' }).click();
	await expect(versions.getByRole('link')).toHaveCount(5);
});

test('a benchmark with one version has no switcher', async ({ page }) => {
	await page.goto('/benchmark/VisualSolo-v1/');
	await expect(page.getByRole('heading', { name: 'VisualSolo' }).first()).toBeVisible();
	await expect(page.getByRole('navigation', { name: /^Versions of/ })).toHaveCount(0);
});

test.describe('/benchmarks version row', () => {
	const card = (page: import('@playwright/test').Page, name: string) =>
		page.locator('article.card').filter({ has: page.getByRole('link', { name, exact: true }) });

	test('one card per benchmark opens the latest; each version opens itself', async ({ page }) => {
		await page.goto('/benchmarks');
		const bench = card(page, 'VisualBench');
		await expect(bench).toHaveCount(1);
		await expect(bench.getByRole('link', { name: 'VisualBench', exact: true })).toHaveAttribute(
			'href',
			/\/benchmark\/VisualBench-v2$/
		);
		await expect(bench.getByRole('list').getByRole('link')).toHaveText(['v2', 'v1']);
		await bench.getByRole('link', { name: 'VisualBench v1' }).click();
		await expect(page).toHaveURL(/\/benchmark\/VisualBench-v1\/?$/);
	});

	test('an older version name finds its family card', async ({ page }) => {
		await page.goto('/benchmarks');
		await page.getByRole('searchbox', { name: 'Search benchmarks' }).fill('VisualBench(v1)');
		await expect(page.locator('article.card')).toHaveCount(1);
		await expect(card(page, 'VisualBench')).toBeVisible();
	});

	test('many versions fold behind a toggle', async ({ page }) => {
		await page.goto('/benchmarks');
		const many = card(page, 'VisualMany');
		const links = many.getByRole('list').getByRole('link');
		await expect(links).toHaveText(['v3.4', 'v3.3', 'v3.2', 'v3.1']);
		const toggle = many.getByRole('button', { name: '+6 more' });
		await expect(toggle).toHaveAttribute('aria-expanded', 'false');
		await toggle.click();
		await expect(links).toHaveCount(10);
		await expect(links.last()).toHaveText('v1');
		await many.getByRole('button', { name: 'Show fewer' }).click();
		await expect(links).toHaveCount(4);
		// The toggle doesn't open the card.
		await expect(page).toHaveURL(/\/benchmarks\/?$/);
	});
});
