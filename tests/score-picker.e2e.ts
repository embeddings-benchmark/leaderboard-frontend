import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

// Score picker on /benchmark/[name]: the "Rank by" select in the toolbar
// (Elo / Borda / Mean (Task) / Mean (TaskType)) drives rank, row
// order, the score column and the chart tabs' Y axis, synced to `?score=`.
//
// Fixture contract (tests/fixtures/mockSummary.ts): every row carries a
// `btScore` that is monotone in `meanTask`, with a ±12 interval.

const BENCH_SLUG = encodeURIComponent('MTEB(eng, v2)');

function rows(page: Page): Locator {
	return page.locator('main table.tbl tbody tr');
}
function rankBy(page: Page): Locator {
	return page.getByLabel('Rank by');
}
// `stickyHead` clones the <thead> into an overlay; take the real table's.
function scoreHeader(page: Page): Locator {
	return page.locator('main table.tbl thead th.score-head').first();
}

async function gotoSummary(page: Page, query = '') {
	await page.goto(`/benchmark/${BENCH_SLUG}${query}`);
	await expect(rows(page).first()).toBeVisible({ timeout: 15_000 });
}

const readScores = (page: Page) =>
	rows(page).evaluateAll((trs) =>
		trs.map((tr) =>
			parseFloat((tr.querySelector('.score-value')?.textContent ?? '').replace(/,/g, ''))
		)
	);

test.describe('Summary score picker', () => {
	test('defaults to Elo with a fill bar and CI error bar, rows best first', async ({ page }) => {
		await gotoSummary(page);
		await expect(rankBy(page)).toHaveValue('btScore');
		await expect(scoreHeader(page)).toContainText('Elo');
		await expect(rows(page).first().locator('.score-ci')).toBeVisible();
		await expect(rows(page).first().locator('.score-fill')).toBeVisible();
		await expect(rows(page).first().locator('.score-bar')).toHaveAttribute(
			'title',
			/95% CI \d+–\d+/
		);
		await expect
			.poll(async () => {
				const v = (await readScores(page)).filter((x) => !Number.isNaN(x));
				return v.length > 1 && v.every((x, i) => i === 0 || x <= v[i - 1]);
			})
			.toBe(true);
	});

	test('picking another score re-ranks and syncs the URL', async ({ page }) => {
		await gotoSummary(page);
		await rankBy(page).selectOption('meanTask');
		await expect(page).toHaveURL(/[?&]score=meanTask/);
		await expect(scoreHeader(page)).toContainText('Mean (Task)');
		await expect(rows(page).first().locator('.score-ci')).toHaveCount(0); // error bar is BT-only
		await expect(rows(page).first().locator('.score-fill')).toBeVisible();
		await expect(rows(page).first().locator('.rank-num')).toHaveText('1');
		await expect
			.poll(async () => {
				const v = (await readScores(page)).filter((x) => !Number.isNaN(x));
				return v.length > 1 && v.every((x, i) => i === 0 || x <= v[i - 1]);
			})
			.toBe(true);
	});

	test('restores the score from the URL', async ({ page }) => {
		await gotoSummary(page, '?score=borda');
		await expect(rankBy(page)).toHaveValue('borda');
	});

	test('the score header sorts like the other headers', async ({ page }) => {
		await gotoSummary(page);
		const button = scoreHeader(page).getByRole('button', { name: /^Elo/ });
		await button.click();
		await expect(scoreHeader(page)).toHaveAttribute('aria-sort', 'descending');
		await button.click();
		await expect(scoreHeader(page)).toHaveAttribute('aria-sort', 'ascending');
		await expect
			.poll(async () => {
				const v = (await readScores(page)).filter((x) => !Number.isNaN(x));
				return v.length > 1 && v.every((x, i) => i === 0 || x >= v[i - 1]);
			})
			.toBe(true);
	});

	test('the chart Y axis follows the same choice', async ({ page }) => {
		await gotoSummary(page, '?score=meanTaskType&tab=perf_size');
		await expect(rankBy(page)).toHaveValue('meanTaskType');
		const chart = page.locator('.scatter:visible');
		await expect(chart).toContainText('Mean (TaskType)');
		await rankBy(page).selectOption('btScore');
		await expect(page).not.toHaveURL(/[?&]score=/);
		await expect(chart).toContainText('Elo');
		await page.getByLabel('X axis').selectOption('total');
		await expect(page).toHaveURL(/[?&]x=total/);
	});

	test('there is no separate BT scores tab', async ({ page }) => {
		await gotoSummary(page);
		await expect(page.getByRole('tab', { name: 'BT scores' })).toHaveCount(0);
	});
});

test.describe('Chart tabs (SVG, no Plotly)', () => {
	for (const tab of ['perf_size', 'perf_time']) {
		test(`${tab}: draws points and links the side panel to the chart`, async ({ page }) => {
			await page.goto(`/benchmark/${BENCH_SLUG}?tab=${tab}`);
			const chart = page.locator('.scatter:visible');
			await expect(chart.locator('svg .pt').first()).toBeVisible({ timeout: 15_000 });
			await expect(page.locator('.js-plotly-plot')).toHaveCount(0);
			// Hovering a frontier entry shows that model's tooltip on the chart.
			const entry = page.locator('.frontier-chart:visible .panel li').first();
			const name = (await entry.locator('.tbl-model-name').innerText()).trim();
			await entry.hover();
			await expect(chart.locator('.tip strong')).toHaveText(name);
		});
	}
});

test.describe('Score explanation', () => {
	test("the score header's Learn more opens every score's explanation, starting at the picked one", async ({
		page
	}) => {
		await gotoSummary(page, '?score=borda');
		// The header's tip ends in "Learn more".
		await scoreHeader(page).hover();
		await page.getByRole('tooltip').getByRole('button', { name: 'Learn more' }).click();
		const dialog = page.getByRole('dialog', { name: 'How models are ranked' });
		await expect(dialog).toBeVisible();
		await expect(dialog).toContainText('Points per task');
		await dialog.getByRole('radio', { name: 'Elo' }).click();
		await expect(dialog).toContainText('A missing result contributes no win, loss or draw');
		await dialog.getByRole('button', { name: 'Close' }).click();
		await expect(dialog).toBeHidden();
		// Explaining another score doesn't change the ranking, nor sort the table.
		await expect(page).toHaveURL(/[?&]score=borda/);
		await expect(scoreHeader(page)).toHaveAttribute('aria-sort', 'none');
	});

	test('the Task information tab carries neither the explanation nor the picker', async ({
		page
	}) => {
		await page.goto(`/benchmark/${BENCH_SLUG}?tab=task_info`);
		await expect(page.getByRole('tab', { name: 'Task information' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(page.getByText('Missing scores')).toHaveCount(0);
		await expect(page.getByLabel('Rank by')).toHaveCount(0);
	});
});
