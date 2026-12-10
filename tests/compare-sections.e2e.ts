import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// /compare's sections against the mock API (tests/mock-api.ts): per-language
// standings, the public vs. private fit (RTEB(eng, beta) has private tasks),
// LongEmbed by length, selected tasks, the chart tooltips and an axe scan.

const MODELS = ['gemini-embedding-001', 'qwen3-embedding-8b', 'Linq-Embed-Mistral'];
const URL =
	'/compare?' +
	MODELS.map((m) => `model=${encodeURIComponent(m)}`).join('&') +
	'&task=Task_1&task=RtebEng_6';

const section = (page: Page, heading: string) =>
	page.locator('section.cmp-section', {
		has: page.getByRole('heading', { name: heading, exact: true })
	});

async function open(page: Page) {
	await page.goto(URL);
	// The benchmark plot is the first section to fill in.
	await expect(page.locator('.dot-rows .dot').first()).toBeVisible({ timeout: 20_000 });
}

test.describe('/compare sections', () => {
	test('languages rank each model against the field', async ({ page }) => {
		await open(page);
		const langs = section(page, 'Languages');
		await expect(langs.locator('.lang').first()).toBeVisible({ timeout: 15_000 });
		await expect(langs).toContainText(/#\d+ of \d+/);
		await expect(langs.getByText('Relatively strongest').first()).toBeVisible();
	});

	test('public vs. private plots the fit for a benchmark with private tasks', async ({ page }) => {
		await open(page);
		const sec = section(page, 'Public vs. private tasks');
		// The default (ViDoRe v3.1) isn't in the mocks: falls back to the only option.
		await expect(sec.getByRole('combobox')).toHaveValue('RTEB(eng, beta)', { timeout: 15_000 });
		await expect(sec.locator('circle.pick')).toHaveCount(3);
		await expect(sec.locator('circle.field').first()).toBeAttached();
		await expect(sec.getByText('from the line').first()).toBeVisible();
		// Focusing a compared model shows its tooltip.
		await sec.locator('circle.pick').first().focus();
		const tip = sec.locator('.chart-tip');
		await expect(tip).toContainText('Private score');
		await expect(tip).toContainText('Predicted public');
	});

	test('long context draws a curve per model, labelled with its metric', async ({ page }) => {
		await open(page);
		const sec = section(page, 'Long-context retrieval');
		await expect(sec.locator('path.line')).toHaveCount(3, { timeout: 15_000 });
		await expect(sec.locator('.axis-sub')).toHaveText('nDCG@1');
		// gemini's max tokens (2,048) is in range: it gets a star.
		await expect(sec.locator('polygon.max-tokens').first()).toBeAttached();
		const slider = sec.getByRole('slider', { name: /Score by context length/ });
		await slider.focus();
		await page.keyboard.press('End');
		await expect(slider).toHaveAttribute('aria-valuetext', /^32,768 tokens: /);
		await expect(sec.locator('.chart-tip')).toContainText('32,768 tokens');
	});

	test('task types radar reads out a spoke with the arrow keys', async ({ page }) => {
		await open(page);
		const radar = section(page, 'Task types').getByRole('slider');
		await expect(radar).toBeVisible({ timeout: 15_000 });
		await radar.focus();
		await page.keyboard.press('ArrowRight');
		await expect(radar).toHaveAttribute('aria-valuetext', /: gemini-embedding-001 \d/);
	});

	test('selected tasks: scores, task info on hover, remove on hover', async ({ page }) => {
		await open(page);
		const sec = section(page, 'Selected tasks');
		const table = sec.getByRole('table', { name: 'Main score per selected task' });
		const row = table.getByRole('row').filter({ hasText: 'RtebEng_6' });
		await expect(row.getByRole('cell').first()).toHaveText(/^\d+\.\d\s*$/, { timeout: 15_000 });

		const remove = row.getByRole('button', { name: 'Remove RtebEng_6' });
		await expect(remove).toHaveCSS('opacity', '0');
		await row.getByRole('link', { name: 'RtebEng_6' }).hover();
		await expect(remove).toHaveCSS('opacity', '1');
		const tip = page.locator('.task-tip');
		await expect(tip).toContainText('RtebEng_6');
		await expect(tip).toContainText('Retrieval');
	});

	test('benchmark rows: one model on hover, every model on focus', async ({ page }) => {
		await open(page);
		const plot = page.getByRole('group', { name: /BT score per benchmark/ });
		const track = plot.locator('.track[role=img]').first();
		await expect(track).toHaveAttribute('aria-label', /gemini-embedding-001: BT score [\d,]+/);
		await track.focus();
		const tip = plot.locator('.chart-tip');
		// Display names (the mock's qwen3-embedding-8b shows as Qwen3-Embedding-8B).
		for (const m of ['gemini-embedding-001', 'Qwen3-Embedding-8B', 'Linq-Embed-Mistral'])
			await expect(tip).toContainText(m);
		await expect(tip).toContainText('Zero-shot');

		// Hovering a dot shows only that model; empty track shows nothing.
		await track.blur();
		await track.locator('.dot').first().hover();
		await expect(tip).toContainText('gemini-embedding-001');
		await expect(tip).toContainText('95% interval');
		await expect(tip).not.toContainText('Linq-Embed-Mistral');
		const box = (await track.boundingBox())!;
		await page.mouse.move(box.x + 2, box.y + box.height - 2);
		await expect(tip).toHaveCount(0);

		await plot.getByRole('button', { name: 'What is Zero-shot?' }).hover();
		await expect(page.locator('.hover-portal')).toContainText('not trained on');
	});

	test('has no detectable accessibility violations', async ({ page }) => {
		await open(page);
		await expect(section(page, 'Long-context retrieval').locator('path.line').first()).toBeVisible({
			timeout: 15_000
		});
		const results = await new AxeBuilder({ page })
			.include('main')
			.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
			.analyze();
		const summary = results.violations.map(
			(v) => `${v.id}: ${v.nodes.length}× ${v.nodes[0]?.target.join(' ')}`
		);
		expect(summary).toEqual([]);
	});
});
