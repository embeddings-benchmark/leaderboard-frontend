import { expect, test, type Page } from '@playwright/test';

// Screenshot baselines for /compare's sections, chart tooltips and the phone
// layout of the benchmark plot. Baselines live in
// `tests/__screenshots__/compare.visual.ts/`; regenerate them with
// `make update-visual` (Linux Docker image — see playwright.config.ts).
//
// Data comes from the mock API (tests/mock-api.ts): the summary fixture's
// models, RTEB(eng, beta) for the public vs. private plot, LongEmbed's mock
// needle / passkey splits, and two tasks picked by name.

const MODELS = ['gemini-embedding-001', 'qwen3-embedding-8b', 'Linq-Embed-Mistral'];
const URL =
	'/compare?' +
	MODELS.map((m) => `model=${encodeURIComponent(m)}`).join('&') +
	'&task=Task_1&task=RtebEng_6';

const SECTIONS = [
	['Across benchmarks', 'across-benchmarks'],
	['Public vs. private tasks', 'public-private'],
	['Languages', 'languages'],
	['Task types', 'task-types'],
	['Long-context retrieval', 'long-context'],
	['Selected tasks', 'selected-tasks'],
	['Model details', 'model-details']
] as const;

const section = (page: Page, heading: string) =>
	page.locator('section.cmp-section', {
		has: page.getByRole('heading', { name: heading, exact: true })
	});

async function open(page: Page) {
	await page.goto(URL);
	await expect(page.locator('.dot-rows .dot').first()).toBeVisible({ timeout: 20_000 });
	// Every async section has drawn.
	await expect(section(page, 'Long-context retrieval').locator('path.line')).toHaveCount(3, {
		timeout: 15_000
	});
	await expect(section(page, 'Public vs. private tasks').locator('circle.pick')).toHaveCount(3);
	await expect(section(page, 'Languages').locator('.lang').first()).toBeVisible();
}

for (const theme of ['light', 'dark'] as const) {
	test.describe(`${theme} theme`, () => {
		test.use({ colorScheme: theme });

		test('/compare model cards', async ({ page }) => {
			await open(page);
			await expect(page.locator('.specs')).toHaveScreenshot(`compare-specs-${theme}.png`);
		});

		for (const [heading, file] of SECTIONS) {
			test(`/compare section: ${heading}`, async ({ page }) => {
				await open(page);
				const sec = section(page, heading);
				await sec.scrollIntoViewIfNeeded();
				await expect(sec).toHaveScreenshot(`compare-${file}-${theme}.png`);
			});
		}

		test('/compare tooltips', async ({ page }) => {
			await open(page);
			// Benchmark row: focus shows every model's score.
			const plot = page.getByRole('group', { name: /BT score per benchmark/ });
			await plot.locator('.track[role=img]').first().focus();
			await expect(plot.locator('.chart-tip')).toHaveScreenshot(`compare-tip-row-${theme}.png`);
			// Benchmark row: hovering a dot shows that model only.
			await plot.locator('.track[role=img]').first().blur();
			await plot.locator('.track[role=img] .dot').first().hover();
			await expect(plot.locator('.chart-tip')).toHaveScreenshot(`compare-tip-dot-${theme}.png`);
			// Public vs. private: a compared model.
			const scatter = section(page, 'Public vs. private tasks');
			await scatter.locator('circle.pick').first().focus();
			await expect(scatter.locator('.chart-tip')).toHaveScreenshot(
				`compare-tip-public-private-${theme}.png`
			);
			// Long context: the last length.
			const slider = section(page, 'Long-context retrieval').getByRole('slider');
			await slider.focus();
			await page.keyboard.press('End');
			await expect(section(page, 'Long-context retrieval').locator('.chart-tip')).toHaveScreenshot(
				`compare-tip-long-context-${theme}.png`
			);
			// Task info.
			await section(page, 'Selected tasks').getByRole('link', { name: 'RtebEng_6' }).hover();
			await expect(page.locator('.task-tip')).toHaveScreenshot(`compare-tip-task-${theme}.png`);
		});

		test('/compare benchmark plot on a phone', async ({ page }) => {
			await page.setViewportSize({ width: 390, height: 900 });
			await open(page);
			const plot = page.getByRole('group', { name: /BT score per benchmark/ });
			await expect(plot).toHaveScreenshot(`compare-across-benchmarks-phone-${theme}.png`);
		});
	});
}
