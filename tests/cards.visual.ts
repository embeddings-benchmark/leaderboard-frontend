import { expect, test } from '@playwright/test';

// Screenshot baselines for the overview cards. Baselines live in
// `tests/__screenshots__/cards.visual.ts/`; regenerate them with
// `make update-visual` (Linux Docker image — see playwright.config.ts).
//
// Each card uses a mock entity dedicated to the visual tests, so other
// fixture changes never move the baselines:
//   VisualBench(v1)  benchmark with a newer version (tests/fixtures/mockBenchmarks.ts)
//   VisualBench(v2)  the current version, no note
//   VisualTask       task (tests/mock-api.ts)
// Model cards are covered by `openness.visual.ts`.

const BENCHMARK_CARDS = [
	['VisualBench-v1', 'with-newer-version'],
	['VisualBench-v2', 'current']
] as const;

for (const theme of ['light', 'dark'] as const) {
	test.describe(`${theme} theme`, () => {
		test.use({ colorScheme: theme });

		test('/benchmarks cards', async ({ page }) => {
			await page.goto('/benchmarks');
			for (const [slug, variant] of BENCHMARK_CARDS) {
				const card = page.locator(`a.card[href$="/benchmark/${slug}"]`);
				await expect(card).toBeVisible({ timeout: 15_000 });
				await expect(card).toHaveScreenshot(`benchmark-card-${variant}-${theme}.png`);
			}
		});

		test('/tasks card', async ({ page }) => {
			await page.goto('/tasks');
			const card = page.locator('a.card[href$="/tasks/VisualTask"]');
			await expect(card).toBeVisible({ timeout: 15_000 });
			await expect(card).toHaveScreenshot(`task-card-${theme}.png`);
		});
	});
}
