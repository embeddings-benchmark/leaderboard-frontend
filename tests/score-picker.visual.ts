import { expect, test } from '@playwright/test';

// Screenshot baselines for the benchmark page's toolbar ("Rank by" next to the
// search bar, and the X axis on the size chart), the score column header and
// the explanation dialog its tooltip's "Learn more" opens. Baselines live in
// `tests/__screenshots__/score-picker.visual.ts/`; regenerate them with
// `make update-visual` (Linux Docker image — see playwright.config.ts).
//
// Uses the dedicated `VisualBench(v2)` mock (tests/fixtures/mockBenchmarks.ts),
// so the baselines don't move when the other fixtures change.

const URL = '/benchmark/VisualBench-v2/';

for (const theme of ['light', 'dark'] as const) {
	test.describe(`${theme} theme`, () => {
		test.use({ colorScheme: theme });

		test('toolbar and score header', async ({ page }) => {
			await page.goto(URL);
			await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 15_000 });
			await expect(page.locator('.toolbar-row')).toHaveScreenshot(`toolbar-summary-${theme}.png`);
			// `stickyHead` clones the <thead>; take the real table's.
			await expect(page.locator('main table.tbl thead th.score-head').first()).toHaveScreenshot(
				`score-header-${theme}.png`
			);
		});

		test('toolbar on the size chart', async ({ page }) => {
			await page.goto(`${URL}?tab=perf_size`);
			await expect(page.locator('.scatter:visible')).toBeVisible({ timeout: 15_000 });
			await expect(page.locator('.toolbar-row')).toHaveScreenshot(`toolbar-perf-size-${theme}.png`);
		});

		test('toolbar, phone width', async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			await page.goto(URL);
			await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 15_000 });
			await expect(page.locator('.toolbar-row')).toHaveScreenshot(`toolbar-phone-${theme}.png`);
		});

		for (const [score, name] of [
			['Elo', 'bt'],
			['Borda', 'borda']
		] as const) {
			test(`explanation dialog, ${name}`, async ({ page }) => {
				await page.goto(URL);
				await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 15_000 });
				await page.locator('main table.tbl thead th.score-head').first().hover();
				await page.getByRole('tooltip').getByRole('button', { name: 'Learn more' }).click();
				const dialog = page.getByRole('dialog', { name: 'How models are ranked' });
				await dialog.getByRole('radio', { name: score }).click();
				await expect(dialog).toHaveScreenshot(`explainer-${name}-${theme}.png`);
			});
		}
	});
}
