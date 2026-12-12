import { expect, test } from '@playwright/test';

// Screenshot baselines for the overview cards. Baselines live in
// `tests/__screenshots__/cards.visual.ts/`; regenerate them with
// `make update-visual` (Linux Docker image — see playwright.config.ts).
//
// Each card uses a mock entity dedicated to the visual tests, so other
// fixture changes never move the baselines:
//   VisualBench      two versions (tests/fixtures/mockBenchmarks.ts)
//   VisualSolo       a single version: no version row
//   VisualMany       ten versions, folded and unfolded
//   VisualTask       task (tests/mock-api.ts)
// Model cards are covered by `openness.visual.ts`.

const BENCHMARK_CARDS = [
	['VisualBench-v2', 'with-versions'],
	['VisualSolo-v1', 'single-version'],
	['VisualMany-v3.4', 'many-versions']
] as const;

for (const theme of ['light', 'dark'] as const) {
	test.describe(`${theme} theme`, () => {
		test.use({ colorScheme: theme });

		test('/benchmarks cards', async ({ page }) => {
			await page.goto('/benchmarks');
			// Located by the title link, which opens the latest version.
			const card = (slug: string) =>
				page.locator(`article.card:has(a.card-main[href$="/benchmark/${slug}"])`);
			for (const [slug, variant] of BENCHMARK_CARDS) {
				await expect(card(slug)).toBeVisible({ timeout: 15_000 });
				await expect(card(slug)).toHaveScreenshot(`benchmark-card-${variant}-${theme}.png`);
			}
			await card('VisualMany-v3.4').getByRole('button', { name: /more$/ }).click();
			await expect(card('VisualMany-v3.4')).toHaveScreenshot(
				`benchmark-card-many-versions-expanded-${theme}.png`
			);
		});

		test('/tasks card', async ({ page }) => {
			await page.goto('/tasks');
			const card = page.locator('a.card[href$="/tasks/VisualTask"]');
			await expect(card).toBeVisible({ timeout: 15_000 });
			await expect(card).toHaveScreenshot(`task-card-${theme}.png`);
		});
	});
}
