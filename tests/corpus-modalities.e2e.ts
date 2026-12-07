import { expect, test } from '@playwright/test';
import type { SummaryRow, BenchmarkSummary } from '../src/lib/types';

let runs: SummaryRow[];
let taskNames: string[];
test.beforeEach(async ({ page }) => {
	await page.route('**/v1/benchmarks/*/scores*', async (route) => {
		const response = await route.fetch();
		const summary: BenchmarkSummary = await response.json();
		const tasks = summary.tasksMeta
			.slice(0, 2)
			.map((t) => ({ ...t, languages: ['English', 'French'] }));
		taskNames = tasks.map((t) => t.name);
		const base = summary.rows[0];
		const run = (id: string, mode: string[] | null, score: number): SummaryRow => ({
			...base,
			experimentId: id || null,
			modelRevision: id || null,
			experiments: mode ? { corpus_modalities: mode } : null,
			scoresByTask: Object.fromEntries(taskNames.map((t) => [t, score])),
			meanTask: score
		});
		runs = [
			run('text-old', ['text'], 0.61),
			run('text-new', ['text'], 0.62),
			run('image', ['image'], 0.63),
			run('combined', ['image', 'text'], 0.65),
			run('', null, 0.6),
			{ ...run('', null, 0.59), model: summary.rows[1].model }
		];
		await route.fulfill({
			response,
			json: {
				...summary,
				tasksMeta: tasks,
				tasks: taskNames,
				taskTypes: [...new Set(tasks.map((t) => t.type))],
				rows: runs
			}
		});
	});
	await page.route('**/v1/benchmarks/*/per-language*', async (route) => {
		await route.fulfill({
			json: {
				benchmarkName: 'ViDoRe(v3)',
				rows: [...runs].reverse().map((r) => ({
					modelName: r.model.name,
					experiments: r.experiments,
					experimentId: r.experimentId,
					modelRevision: r.modelRevision,
					scoresByLanguage: { English: r.meanTask, French: r.meanTask }
				}))
			}
		});
	});
});

test('corpus mode switches exclusively, survives reload, and toggles back to one row per model', async ({
	page
}) => {
	await page.goto('/benchmark/ViDoRe-v3/');
	const table = page.getByRole('table', { name: 'Model leaderboard', exact: true });
	const facet = page.getByRole('region', { name: 'Corpus modalities' });
	await expect(table.locator('tbody tr')).toHaveCount(2);
	for (const [mode, score] of [
		['Text', '62.00'],
		['Image', '63.00'],
		['Image + text', '65.00']
	]) {
		await facet.getByText(mode, { exact: true }).click();
		await expect(table.locator('tbody tr')).toHaveCount(1);
		await expect(table).toContainText(score);
		await expect(facet.locator('input:checked')).toHaveCount(1);
	}
	await page.reload();
	await expect(table.locator('tbody tr')).toHaveCount(1);
	await expect(table).toContainText('65.00');
	await facet.getByText('Image + text', { exact: true }).click();
	await expect(table.locator('tbody tr')).toHaveCount(2);
	await expect(facet.locator('input:checked')).toHaveCount(0);
});

test('per-language scores join the selected revision and request the selected tasks', async ({
	page
}) => {
	const requests: string[][] = [];
	page.on('request', (request) => {
		const url = new URL(request.url());
		if (url.pathname.endsWith('/per-language')) requests.push(url.searchParams.getAll('tasks'));
	});
	await page.goto('/benchmark/ViDoRe-v3/?corpus=text&tab=perf_language');
	const table = page.getByRole('table', { name: 'Per-language scores', exact: true });
	await expect(table.locator('tbody tr')).toHaveCount(1);
	await expect(table).toContainText('62.00');
	await expect(table).not.toContainText('61.00');
	expect(requests[0]).toEqual([...taskNames].sort());
	await page.goto(
		`/benchmark/ViDoRe-v3/?corpus=text&tab=perf_language&tasks=${encodeURIComponent(taskNames[0])}`
	);
	await expect(table).toContainText('62.00');
	expect(requests.at(-1)).toEqual([taskNames[0]]);
});
