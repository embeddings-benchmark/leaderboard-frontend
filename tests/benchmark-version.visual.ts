import { expect, test } from '@playwright/test';

// Screenshot baselines for the "newer version available" banner on a
// superseded benchmark's page. Baselines live in
// `tests/__screenshots__/benchmark-version.visual.ts/`; regenerate them with
// `make update-visual` (Linux Docker image — see playwright.config.ts).
//
// Uses the dedicated `VisualBench(v1)` → `VisualBench(v2)` mock pair
// (tests/fixtures/mockBenchmarks.ts), so the baselines don't move when the
// other fixtures change.

const URL = '/benchmark/VisualBench-v1/';

for (const theme of ['light', 'dark'] as const) {
	test.describe(`${theme} theme`, () => {
		test.use({ colorScheme: theme });

		test.beforeEach(async ({ page }) => {
			await page.goto(URL);
			// The hero's Models KPI fills in once the scores load.
			await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 15_000 });
		});

		test('newer-version banner', async ({ page }) => {
			const banner = page.getByRole('complementary', { name: 'Newer version available' });
			await expect(banner).toHaveScreenshot(`newer-banner-${theme}.png`);
		});

		test('hero with the newer-version banner', async ({ page }) => {
			// The whole hero, so the banner's placement and spacing show.
			await expect(page.locator('section.hero')).toHaveScreenshot(`hero-with-banner-${theme}.png`);
		});
	});
}
