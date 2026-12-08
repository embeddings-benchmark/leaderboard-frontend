import { beforeEach, describe, expect, it } from 'vitest';
import type { BenchmarkSummary, SummaryRow, TaskMeta } from '$lib/types';
import { applyFilters, filters } from '$lib/stores/filters.svelte';
import { rankRows, renumber, zeroShotPct } from '$lib/ranking';

function makeRow(name: string, scoresByTask: Record<string, number>, rank = 1): SummaryRow {
	return {
		rank,
		model: {
			name,
			displayName: name,
			org: '',
			zeroShotPct: 100,
			activeParamsB: 1,
			totalParamsB: 1,
			embeddingDim: 8,
			maxTokens: 8,
			modelType: 'dense',
			instructionTuned: false,
			openWeights: true,
			sentenceTransformersCompatible: true
		},
		zeroShotPct: 100,
		activeParamsB: 1,
		totalParamsB: 1,
		embeddingDim: 8,
		maxTokens: 8,
		meanTask: null,
		meanTaskType: null,
		scoresByTask,
		scoresByTaskType: {}
	};
}

function makeTask(name: string, overrides: Partial<TaskMeta> = {}): TaskMeta {
	return {
		name,
		type: 'Retrieval',
		simplifiedType: 'retrieval',
		languages: ['English', 'French'],
		domains: [],
		modalities: ['text'],
		description: '',
		...overrides
	};
}

let count = 0;
function makeSummary(
	tasksMeta: TaskMeta[],
	rows: SummaryRow[],
	overrides: Partial<BenchmarkSummary> = {}
): BenchmarkSummary {
	const tasks = tasksMeta.map((t) => t.name);
	return {
		// A new name makes `initFor` reset the filters.
		benchmarkName: `Bench${count++}`,
		taskTypes: [...new Set(tasksMeta.map((t) => t.type))],
		tasks,
		tasksMeta,
		rows,
		aggregations: ['mean_task'],
		rankedTasks: tasks,
		primaryMetric: 'mean_task',
		sortBy: [],
		...overrides
	};
}

const order = (rows: { row: SummaryRow; rank: number }[]) =>
	rows.map((r) => [r.row.model.name, r.rank]);
const shown = (s: BenchmarkSummary) => s.rows.map((r) => [r.model.name, r.rank]);

beforeEach(() => {
	filters.resetModelFilters();
});

describe('rankRows', () => {
	// `steady` wins two of three tasks, `spiky` has the higher mean.
	const tasksMeta = [makeTask('A'), makeTask('B'), makeTask('C')];
	const rows = () => [
		makeRow('steady', { A: 0.5, B: 0.5, C: 0.1 }),
		makeRow('spiky', { A: 0.4, B: 0.4, C: 1 })
	];

	it('uses Borda count by default and the sort metric when there is one', () => {
		const borda = makeSummary(tasksMeta, rows());
		expect(order(rankRows(borda, borda.tasks))).toEqual([
			['steady', 1],
			['spiky', 2]
		]);
		const byMean = makeSummary(tasksMeta, rows(), { sortBy: ['mean_task'] });
		expect(order(rankRows(byMean, byMean.tasks))).toEqual([
			['spiky', 1],
			['steady', 2]
		]);
	});

	it('breaks ties with the next metric, then the API order, with missing scores last', () => {
		const meta = [makeTask('pub'), makeTask('priv', { isPublic: false })];
		const s = makeSummary(
			meta,
			[
				makeRow('partial', { pub: 1 }, 4),
				makeRow('second', { pub: 0.4, priv: 0.6 }, 3),
				makeRow('first', { pub: 0.6, priv: 0.4 }, 1),
				makeRow('same', { pub: 0.6, priv: 0.4 }, 2)
			],
			{ sortBy: ['mean_task', 'mean_public', 'mean_private'] }
		);
		expect(order(rankRows(s, s.tasks))).toEqual([
			['first', 1],
			['same', 2],
			['second', 3],
			['partial', 4]
		]);
	});

	it('weights subsets equally when the API sends them', () => {
		const x = {
			...makeRow('x', { A: 0.5, B: 0.4 }),
			scoresBySubset: { A: { en: 0.5 }, B: { en: 0.4, fr: 0.4 } }
		};
		const y = {
			...makeRow('y', { A: 0.6, B: 0.3 }),
			scoresBySubset: { A: { en: 0.6 }, B: { en: 0.3, fr: 0.3 } }
		};
		const s = makeSummary([makeTask('A'), makeTask('B')], [y, x], {
			primaryMetric: 'mean_subset',
			subsetsByTask: { A: ['en'], B: ['en', 'fr'] }
		});
		const ranked = rankRows(s, s.tasks);
		// Over tasks they would tie; `x` wins two of the three subsets.
		expect(order(ranked)).toEqual([
			['x', 1],
			['y', 2]
		]);
		expect(ranked[0].metrics.mean_subset).toBeCloseTo(1.3 / 3, 10);
		expect(rankRows(s, ['A'])[0].row.model.name).toBe('y');
	});

	it('does not share points between rows with the same id', () => {
		const s = makeSummary(
			[makeTask('A')],
			[makeRow('dup', { A: 0.9 }), makeRow('other', { A: 0.5 }), makeRow('dup', { A: 0.1 })]
		);
		expect(order(rankRows(s, s.tasks))).toEqual([
			['dup', 1],
			['other', 2],
			['dup', 3]
		]);
	});
});

describe('applyFilters follows the backend', () => {
	it('leaves private RTEB tasks out of means and ranks', () => {
		const s = makeSummary(
			[makeTask('pub1'), makeTask('pub2'), makeTask('priv', { isPublic: false })],
			[
				makeRow('best', { pub1: 0.9, pub2: 0.9 }, 1),
				makeRow('other', { pub1: 0.5, pub2: 0.5, priv: 1 }, 2)
			],
			{ rankedTasks: ['pub1', 'pub2'] }
		);
		filters.initFor(s);
		filters.toggleInSet('tasks', 'pub2');
		const out = applyFilters(s);
		expect(shown(out)).toEqual([
			['best', 1],
			['other', 2]
		]);
		expect(out.rows.map((r) => r.meanTask)).toEqual([0.9, 0.5]);
	});

	it('keeps the primary metric in meanTask, ignoring tasks without results', () => {
		const s = makeSummary(
			[
				makeTask('R1'),
				makeTask('R2'),
				makeTask('C1', { type: 'Classification' }),
				makeTask('C2', { type: 'Classification' }),
				makeTask('noResults', { type: 'STS' })
			],
			[makeRow('m', { R1: 0.2, R2: 0.4, C1: 0.9, C2: 0.1 })],
			{
				tasks: ['R1', 'R2', 'C1', 'C2'],
				rankedTasks: ['R1', 'R2', 'C1', 'C2'],
				primaryMetric: 'mean_task_type',
				sortBy: ['mean_task_type']
			}
		);
		filters.initFor(s);
		filters.toggleInSet('tasks', 'C2');
		const [row] = applyFilters(s).rows;
		expect(row.meanTask).toBeCloseTo((0.3 + 0.9) / 2, 10);
		expect(row.meanTaskType).toBeCloseTo((0.3 + 0.9) / 2, 10);
	});

	it('does not reorder models when a model filter hides some of them', () => {
		// Overall `x` beats `y` only because of how `z` places between them.
		const tasks = ['A', 'B', 'C'];
		const z = makeRow('z', { A: 0.5, B: 0.2, C: 0.2 });
		z.model.modelType = 'sparse';
		const rows = [
			makeRow('x', { A: 0.9, B: 0.3, C: 0.3 }),
			makeRow('y', { A: 0.1, B: 0.4, C: 0.4 }),
			z
		];
		const s = makeSummary(
			[...tasks, 'D'].map((t) => makeTask(t)),
			rows
		);
		filters.initFor(s);
		filters.toggleInSet('tasks', 'D');
		const before = shown(applyFilters(s)).map(([name]) => name);
		filters.toggleInSet('modelTypes', 'sparse');
		const after = shown(applyFilters(s)).map(([name]) => name);
		expect(after).toEqual(before.filter((name) => name !== 'z'));
	});

	it('updates the zero-shot percentage and filter for the visible tasks', () => {
		const row = { ...makeRow('m', { A: 0.5, B: 0.5 }), zeroShotPct: 50, trainedOnTasks: ['A'] };
		const s = makeSummary([makeTask('A'), makeTask('B')], [row]);
		filters.initFor(s);
		filters.zeroShot = 'only_zero_shot';
		expect(applyFilters(s).rows).toHaveLength(0);
		filters.toggleInSet('tasks', 'A');
		expect(applyFilters(s).rows.map((r) => r.zeroShotPct)).toEqual([100]);
	});

	it('averages present scores under a language filter, but not for custom groups', () => {
		const s = makeSummary(
			[makeTask('A'), makeTask('B'), makeTask('C')],
			[makeRow('m', { A: 0.6 })],
			{
				primaryMetric: 'mean_task_type',
				customGroupings: [{ name: 'Dim', groups: [{ label: 'G', tasks: ['A', 'B'] }] }]
			}
		);
		filters.initFor(s);
		filters.toggleInSet('languages', 'French');
		filters.toggleInSet('tasks', 'C');
		const out = applyFilters(s);
		expect(out.primaryMetric).toBe('mean_task');
		expect(out.rows[0].meanTask).toBe(0.6);
		expect(out.rows[0].scoresByCustomGroup).toEqual({});
	});
});

describe('renumber', () => {
	it('keeps rank order and ties when rows are not sorted by rank', () => {
		const rows = [
			makeRow('a', {}, 1),
			makeRow('b', {}, 8),
			makeRow('c', {}, 3),
			makeRow('d', {}, 3)
		];
		expect(renumber(rows).map((r) => r.rank)).toEqual([1, 4, 2, 2]);
	});
});

describe('zeroShotPct', () => {
	it('truncates like the backend and keeps unknown as -1', () => {
		const row = { ...makeRow('m', {}), trainedOnTasks: ['A', 'other'] };
		expect(zeroShotPct(row, ['A', 'B', 'C'])).toBe(66);
		expect(zeroShotPct({ ...row, zeroShotPct: -1 }, ['A'])).toBe(-1);
	});
});
