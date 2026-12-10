import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

// Score picker on /benchmark/[name]: the Summary table's score column header
// is a <select> (BT Score / Borda Count / Mean (Task) / Mean (TaskType)) that
// drives rank, row order and the chart tabs' Y axis, synced to `?score=`.
//
// Fixture contract (tests/fixtures/mockSummary.ts): every row carries a
// `btScore` that is monotone in `meanTask`, with a ±12 interval.

const BENCH_SLUG = encodeURIComponent('MTEB(eng, v2)');

function rows(page: Page): Locator {
	return page.locator('main table.tbl tbody tr');
}
// `stickyHead` clones the <thead> into an overlay; take the real table's.
function scoreSelect(page: Page): Locator {
	return page.locator('main table.tbl thead select.score-select').first();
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
	test('defaults to BT Score with a fill bar and CI error bar, rows best first', async ({
		page
	}) => {
		await gotoSummary(page);
		await expect(scoreSelect(page)).toHaveValue('btScore');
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
		await scoreSelect(page).selectOption('meanTask');
		await expect(page).toHaveURL(/[?&]score=meanTask/);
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
		await expect(scoreSelect(page)).toHaveValue('borda');
	});

	test('the chart Y axis follows the same choice', async ({ page }) => {
		await gotoSummary(page, '?score=meanTaskType&tab=perf_size');
		const y = page.getByLabel('Y axis').first();
		await expect(y).toHaveValue('meanTaskType');
		await y.selectOption('btScore');
		await expect(page).not.toHaveURL(/[?&]score=/);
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

test.describe('BT score explanation', () => {
	test('Task information tab explains the method', async ({ page }) => {
		await page.goto(`/benchmark/${BENCH_SLUG}?tab=task_info`);
		const details = page.locator('details.bt-score-explainer');
		await expect(details).toBeVisible();
		await details.locator('summary').click();
		await expect(details).toContainText('Missing scores');
	});
});
