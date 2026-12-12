import { expect, test } from '@playwright/test';

// Screenshot baselines for the benchmark page's version switcher and the
// notice on an older version. Baselines live in
// `tests/__screenshots__/benchmark-version.visual.ts/`; regenerate them with
// `make update-visual` (Linux Docker image — see playwright.config.ts).
//
// Uses the dedicated `VisualBench(v1)` → `VisualBench(v2)` pair and the
// ten-version `VisualMany` family (tests/fixtures/mockBenchmarks.ts), so the
// baselines don't move when the other fixtures change.

const PAGES = [
	['VisualBench-v1', 'older-version'],
	['VisualBench-v2', 'latest-version'],
	['VisualMany-v3.4', 'many-versions']
] as const;

for (const theme of ['light', 'dark'] as const) {
	test.describe(`${theme} theme`, () => {
		test.use({ colorScheme: theme });

		for (const [slug, variant] of PAGES) {
			test(`hero, ${variant}`, async ({ page }) => {
				await page.goto(`/benchmark/${slug}/`);
				// The hero's Models KPI fills in once the scores load.
				await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 15_000 });
				await expect(page.locator('section.hero')).toHaveScreenshot(`hero-${variant}-${theme}.png`);
			});
		}

		test('older version of a long family, phone width', async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			await page.goto('/benchmark/VisualMany-v2/');
			await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 15_000 });
			// The notice and the hero together, as they stack on a phone.
			const notice = await page.locator('.older-note').boundingBox();
			const hero = await page.locator('section.hero').boundingBox();
			await expect(page).toHaveScreenshot(`older-many-versions-phone-${theme}.png`, {
				clip: {
					x: 0,
					y: notice!.y - 8,
					width: 390,
					height: hero!.y + hero!.height - notice!.y + 16
				}
			});
		});

		test('older-version notice', async ({ page }) => {
			await page.goto('/benchmark/VisualBench-v1/');
			await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 15_000 });
			await expect(page.locator('.older-note')).toHaveScreenshot(`older-notice-${theme}.png`);
		});
	});
}
