import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const MAX_PICKED = 4;

// The mock catalog has none of the default omni models, so the page seeds the
// top two models of the default focus benchmark instead.
async function waitForCompareReady(page: Page) {
	await expect(modelChips(page)).toHaveCount(2, { timeout: 20_000 });
}

// `page.url()` stays stale after `replaceState`; read through `window.location`.
async function currentUrl(page: Page): Promise<URL> {
	return new URL(await page.evaluate(() => window.location.href));
}

function modelChips(page: Page): Locator {
	return page.locator('main .picker-bar .pick-chip');
}
function modelChipNames(page: Page): Locator {
	return modelChips(page).locator('.pick-name');
}
// Chips show the display name; the URL holds the model name (chip `title`).
async function chipModelNames(page: Page): Promise<string[]> {
	return page.evaluate(() =>
		Array.from(
			document.querySelectorAll<HTMLElement>('main .picker-bar .pick-chip .pick-name')
		).map((el) => el.getAttribute('title') ?? '')
	);
}
function benchmarkPlot(page: Page): Locator {
	return page.getByRole('group', { name: /Elo per benchmark/ });
}

test.describe('/compare models', () => {
	test('seeded models serialise as repeated `?model=` and survive reload', async ({ page }) => {
		await page.goto('/compare');
		await waitForCompareReady(page);
		const names = await modelChipNames(page).allTextContents();
		await expect
			.poll(async () => (await currentUrl(page)).searchParams.getAll('model'))
			.toHaveLength(2);
		const url = await currentUrl(page);
		expect(url.search).not.toMatch(/model=[^&]*%2C/);

		await page.goto(url.toString());
		await waitForCompareReady(page);
		await expect(modelChipNames(page)).toHaveText(names);
	});

	test('legacy comma-joined share links still hydrate', async ({ page }) => {
		await page.goto('/compare');
		await waitForCompareReady(page);
		const ids = await chipModelNames(page);
		const display = await modelChipNames(page).allTextContents();
		await page.goto('/compare?model=' + ids.map(encodeURIComponent).join('%2C'));
		await waitForCompareReady(page);
		await expect(modelChipNames(page)).toHaveText(display);
	});

	test('?model=X seeds exactly that pick', async ({ page }) => {
		await page.goto('/compare?model=' + encodeURIComponent('qwen3-embedding-4b'));
		await expect(modelChips(page)).toHaveCount(1, { timeout: 20_000 });
		await expect(modelChipNames(page).first()).toHaveText('Qwen3-Embedding-4B');
		await expect
			.poll(async () => (await currentUrl(page)).searchParams.getAll('model'))
			.toEqual(['qwen3-embedding-4b']);
	});

	test('add → remove keeps the URL in sync; the picker searches the catalog', async ({ page }) => {
		await page.goto('/compare');
		await waitForCompareReady(page);
		const initial = await chipModelNames(page);

		await page.getByRole('button', { name: '+ Add model' }).click();
		const dialog = page.getByRole('dialog', { name: 'Pick model' });
		await dialog.getByPlaceholder('Search models…').fill('linq');
		await expect(dialog.locator('.picker-row')).toHaveCount(1);
		await dialog.locator('.picker-row').first().click();
		await expect(modelChips(page)).toHaveCount(3);
		await expect
			.poll(async () => (await currentUrl(page)).searchParams.getAll('model'))
			.toEqual([...initial, 'Linq-Embed-Mistral']);

		await dialog.getByPlaceholder('Search models…').fill('zzz-no-such-model');
		await expect(dialog.locator('.picker-empty')).toBeVisible();
		await page.keyboard.press('Escape');

		await page
			.getByRole('button', { name: /Remove .* from the comparison/ })
			.last()
			.click();
		await expect(modelChips(page)).toHaveCount(2);
		await expect
			.poll(async () => (await currentUrl(page)).searchParams.getAll('model'))
			.toEqual(initial);
	});

	test('the add button disappears at MAX_PICKED', async ({ page }) => {
		await page.goto('/compare');
		await waitForCompareReady(page);
		for (let i = 2; i < MAX_PICKED; i++) {
			await page.getByRole('button', { name: '+ Add model' }).click();
			const dialog = page.getByRole('dialog', { name: 'Pick model' });
			await dialog.locator('.picker-row:not(.on)').first().click();
			await expect(modelChips(page)).toHaveCount(i + 1);
			await page.keyboard.press('Escape');
		}
		await expect(page.getByRole('button', { name: '+ Add model' })).toHaveCount(0);
	});

	test('Clear empties the picks and shows the empty state', async ({ page }) => {
		await page.goto('/compare');
		await waitForCompareReady(page);
		await page.getByRole('button', { name: 'Clear' }).click();
		await expect(modelChips(page)).toHaveCount(0);
		await expect(page.locator('section.empty')).toContainText(/Pick at least one model/);
		await expect(benchmarkPlot(page)).toHaveCount(0);
		await expect.poll(async () => (await currentUrl(page)).searchParams.has('model')).toBe(false);
	});
});

test.describe('/compare across benchmarks', () => {
	test('shows the default benchmarks as dots with intervals, grouped by modality, then domain', async ({
		page
	}) => {
		await page.goto('/compare');
		await waitForCompareReady(page);
		const plot = benchmarkPlot(page);
		// One heading per kind: modalities first, then domains and retrieval
		// skills; the group itself is in each row's sub-line.
		const titles = await plot.locator('.group-title').allTextContents();
		expect(titles).toEqual(['Modality', 'Domain', 'Retrieval skill']);
		await expect(plot.locator('.sub-group', { hasText: 'Long context' })).toBeVisible();
		// Two models with BT scores on the mock text benchmarks.
		await expect(plot.getByRole('img', { name: /Elo \d/ }).first()).toBeVisible({
			timeout: 15_000
		});
		await expect(plot.locator('.whisker').first()).toBeVisible();
		// No `?benchmark=` while the default set is shown.
		expect((await currentUrl(page)).searchParams.has('benchmark')).toBe(false);
	});

	test('removing and adding benchmarks writes `?benchmark=`; Reset clears it', async ({ page }) => {
		await page.goto('/compare');
		await waitForCompareReady(page);
		const plot = benchmarkPlot(page);
		await expect(plot.getByRole('img', { name: /Elo \d/ }).first()).toBeVisible({
			timeout: 15_000
		});

		const remove = plot.getByRole('button', { name: /^Remove .*Law/ });
		await remove.focus();
		await remove.click();
		await expect(plot.getByRole('button', { name: /^Remove .*Law/ })).toHaveCount(0);
		await expect
			.poll(async () => (await currentUrl(page)).searchParams.getAll('benchmark'))
			.not.toContain('MTEB(Law, v1)');
		// Names with a comma round-trip without double-encoding.
		const url = await currentUrl(page);
		expect(url.searchParams.getAll('benchmark')).toContain('MTEB(Multilingual, v2.1)');
		expect(url.search).not.toContain('%25');

		await page.getByRole('button', { name: '+ Add benchmark' }).click();
		const dialog = page.getByRole('dialog', { name: 'Pick benchmark' });
		await dialog.getByPlaceholder('Search benchmarks…').fill('BEIR');
		await dialog.locator('.picker-row', { hasText: /^BEIR/ }).first().click();
		await page.keyboard.press('Escape');
		await expect(plot.getByText('Other benchmarks')).toBeVisible();
		await expect
			.poll(async () => (await currentUrl(page)).searchParams.getAll('benchmark'))
			.toContain('BEIR');

		await page.reload();
		await waitForCompareReady(page);
		await expect(benchmarkPlot(page).getByText('Other benchmarks')).toBeVisible();

		await page.getByRole('button', { name: 'Reset' }).first().click();
		await expect
			.poll(async () => (await currentUrl(page)).searchParams.has('benchmark'))
			.toBe(false);
		await expect(benchmarkPlot(page).getByText('Law', { exact: true })).toBeVisible();
	});
});

test.describe('/compare focus benchmark and tasks', () => {
	test('task types have their own benchmark picker, kept in `?types=`', async ({ page }) => {
		await page.goto('/compare');
		await waitForCompareReady(page);
		const types = page.locator('section.cmp-section', {
			has: page.getByRole('heading', { name: 'Task types' })
		});
		await expect(types.getByRole('slider', { name: /per task type/ })).toBeVisible();
		const picker = page.getByLabel('Benchmark for task types');
		await expect(picker).toHaveValue('MTEB(Multilingual, v2.1)');
		await picker.selectOption('MTEB(eng, v2)');
		await expect(types.getByRole('slider', { name: /per task type/ })).toBeVisible();
		await expect
			.poll(async () => (await currentUrl(page)).searchParams.get('types'))
			.toBe('MTEB(eng, v2)');
		// The languages picker is separate.
		expect((await currentUrl(page)).searchParams.has('focus')).toBe(false);
	});

	test('adding a task adds a row and writes `?task=`', async ({ page }) => {
		await page.goto('/compare');
		await waitForCompareReady(page);
		await page.getByRole('button', { name: '+ Add task' }).click();
		const dialog = page.getByRole('dialog', { name: 'Pick task' });
		// Fixtures expose `Task_1..Task_n`; the trailing space narrows the match.
		await dialog.getByPlaceholder(/Search tasks/).fill('Task_1 ');
		await dialog
			.getByRole('button', { name: /^Task_1\b/ })
			.first()
			.click();
		await page.keyboard.press('Escape');

		await expect(page.locator('.task-link', { hasText: /^Task_1$/ })).toBeVisible();
		await expect
			.poll(async () => (await currentUrl(page)).searchParams.getAll('task'))
			.toContain('Task_1');

		await page.reload();
		await waitForCompareReady(page);
		await expect(page.locator('.task-link', { hasText: /^Task_1$/ })).toBeVisible();
	});
});
