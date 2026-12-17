import { beforeEach, describe, expect, it } from 'vitest';
import type { BenchmarkSummary, CustomGrouping, ModelMeta, SummaryRow, TaskMeta } from '$lib/types';
import { scoreOf } from '$lib/score';
import { applyFilters, filters, inParamRange } from './filters.svelte';

// ---------------------------------------------------------------------------
// Fixture builders. Kept tiny so each test reads top-to-bottom: build a
// synthetic summary, toggle filters, assert.
// ---------------------------------------------------------------------------

function makeModel(name: string, overrides: Partial<ModelMeta> = {}): ModelMeta {
	const [org, displayName] = name.includes('/') ? name.split('/') : ['', name];
	return {
		name,
		displayName,
		org,
		zeroShotPct: 100,
		activeParamsB: 1,
		totalParamsB: 1,
		embeddingDim: 768,
		maxTokens: 512,
		modelType: 'dense',
		instructionTuned: false,
		openWeights: true,
		sentenceTransformersCompatible: true,
		...overrides
	};
}

function makeTask(name: string, type: string, overrides: Partial<TaskMeta> = {}): TaskMeta {
	return {
		name,
		type,
		simplifiedType: type.toLowerCase(),
		languages: ['eng-Latn'],
		domains: ['general'],
		modalities: ['text'],
		description: '',
		...overrides
	};
}

// G1 = both Retrieval tasks, G2 = the one Classification task — a task-type
// filter drops G2 entirely while leaving G1 untouched (or partially narrowed
// via the "tasks" facet).
const CUSTOM_GROUPING_FIXTURE: CustomGrouping[] = [
	{
		name: 'Dim',
		groups: [
			{ label: 'G1', tasks: ['T1', 'T2'], description: null },
			{ label: 'G2', tasks: ['T3'], description: null }
		]
	}
];

function meanOf(m: Record<string, number>): number | null {
	const xs = Object.values(m);
	return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

function customGroupMeans(
	scoresByTask: Record<string, number>,
	groupings: CustomGrouping[]
): Record<string, Record<string, number>> {
	const out: Record<string, Record<string, number>> = {};
	for (const dim of groupings) {
		const dimOut: Record<string, number> = {};
		for (const g of dim.groups) {
			const picked: Record<string, number> = {};
			for (const t of g.tasks) {
				const v = scoresByTask[t];
				if (v !== undefined) picked[t] = v;
			}
			const mean = meanOf(picked);
			if (mean !== null) dimOut[g.label] = mean;
		}
		out[dim.name] = dimOut;
	}
	return out;
}

function makeRow(
	rank: number,
	model: ModelMeta,
	scoresByTask: Record<string, number>,
	scoresByTaskType: Record<string, number>,
	scoresByCustomGroup: Record<string, Record<string, number>> = customGroupMeans(
		scoresByTask,
		CUSTOM_GROUPING_FIXTURE
	)
): SummaryRow {
	// Derive the means from the score maps so the fixture matches what the
	// API would emit — `applyFilters` under "no narrowing" preserves
	// `row.meanTask` rather than recomputing, so a `null` fixture would
	// look like a regression on the happy-path assertions.
	return {
		rank,
		model,
		zeroShotPct: model.zeroShotPct,
		activeParamsB: model.activeParamsB,
		totalParamsB: model.totalParamsB,
		embeddingDim: model.embeddingDim,
		maxTokens: model.maxTokens,
		meanTask: meanOf(scoresByTask),
		meanTaskType: meanOf(scoresByTaskType),
		scoresByTask,
		scoresByTaskType,
		scoresByCustomGroup
	};
}

function fixtureSummary(): BenchmarkSummary {
	// Three tasks across two types: retrieval (T1, T2) and classification (T3).
	// Four models with deliberately skewed score distributions so Borda re-rank
	// produces a different order than naive mean.
	const tasks = ['T1', 'T2', 'T3'];
	const taskTypes = ['Retrieval', 'Classification'];
	const tasksMeta: TaskMeta[] = [
		makeTask('T1', 'Retrieval', { languages: ['eng-Latn'], domains: ['general'] }),
		makeTask('T2', 'Retrieval', { languages: ['fra-Latn'], domains: ['legal'] }),
		makeTask('T3', 'Classification', { languages: ['eng-Latn'], domains: ['general'] })
	];

	const a = makeModel('org/A', { modelType: 'dense', openWeights: true });
	const b = makeModel('org/B', { modelType: 'sparse', openWeights: true });
	const c = makeModel('org/C', { modelType: 'dense', openWeights: false }); // proprietary
	const d = makeModel('org/D', { modelType: 'dense', openWeights: true, zeroShotPct: -1 });

	const rows: SummaryRow[] = [
		makeRow(1, a, { T1: 0.9, T2: 0.5, T3: 0.6 }, { Retrieval: 0.7, Classification: 0.6 }),
		makeRow(2, b, { T1: 0.7, T2: 0.8, T3: 0.7 }, { Retrieval: 0.75, Classification: 0.7 }),
		makeRow(3, c, { T1: 0.6, T2: 0.7, T3: 0.5 }, { Retrieval: 0.65, Classification: 0.5 }),
		makeRow(4, d, { T1: 0.8, T2: 0.6, T3: 0.4 }, { Retrieval: 0.7, Classification: 0.4 })
	];

	return {
		benchmarkName: 'TestBench',
		taskTypes,
		tasks,
		tasksMeta,
		rows,
		aggregations: ['mean_task', 'mean_task_type', 'custom_groups'],
		customGroupings: CUSTOM_GROUPING_FIXTURE
	};
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
	// Re-seed the singleton with the fixture's available-set every test so prior
	// mutations don't leak. initFor + resetModelFilters together restore the
	// "everything visible" baseline.
	filters.initFor(fixtureSummary());
	filters.resetModelFilters();
	filters.resetCustomize();
});

describe('applyFilters: no narrowing', () => {
	it('passes every row, every task, and every type through unchanged', () => {
		const out = applyFilters(fixtureSummary());
		expect(out.tasks).toEqual(['T1', 'T2', 'T3']);
		expect(out.taskTypes).toEqual(['Retrieval', 'Classification']);
		expect(out.rows).toHaveLength(4);
	});

	it('recomputes meanTask / meanTaskType from the visible slice', () => {
		const out = applyFilters(fixtureSummary());
		const a = out.rows.find((r) => r.model.name === 'org/A')!;
		// Mean across T1, T2, T3 → (0.9 + 0.5 + 0.6) / 3 = 0.6667
		expect(a.meanTask).toBeCloseTo(2.0 / 3, 5);
		// Mean across both task types → (0.7 + 0.6) / 2 = 0.65
		expect(a.meanTaskType).toBeCloseTo(0.65, 5);
	});

	it('preserves the API order + rank when no task-set narrowing is active', () => {
		// Row-only filters (search query, instructions, …) shouldn't relabel
		// peers' ranks just because some rows got hidden. Without any filter
		// active, the unfiltered view must keep the fixture's API order.
		const out = applyFilters(fixtureSummary());
		expect(out.rows.map((r) => r.model.name)).toEqual(['org/A', 'org/B', 'org/C', 'org/D']);
		expect(out.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
	});
});

describe('applyFilters: task-set narrowing', () => {
	it('shares Borda ranks across tied runs and keeps ranks stable under name search', () => {
		const summary = fixtureSummary();
		const base = makeRow(1, makeModel('org/A'), { T1: 1 }, {});
		const variant = { ...base, experiments: { vector_type: 'multi_vector' } };
		const other = makeRow(3, makeModel('org/B'), { T1: 0 }, {});
		const missing = makeRow(4, makeModel('org/C'), { T3: 1 }, {});
		summary.rows = [base, variant, other, missing];
		filters.setAll('tasks', ['T1'], true);
		expect(applyFilters(summary).rows.map((r) => r.rank)).toEqual([1, 1, 3]);
		filters.nameQuery = 'org/b';
		expect(applyFilters(summary).rows.map((r) => r.rank)).toEqual([3]);
	});

	it('hides tasks dropped by the type filter and recomputes the mean', () => {
		filters.setAll('taskTypes', ['Retrieval'], true); // only Retrieval
		const out = applyFilters(fixtureSummary());
		expect(out.tasks).toEqual(['T1', 'T2']);
		expect(out.taskTypes).toEqual(['Retrieval']);
		const a = out.rows.find((r) => r.model.name === 'org/A')!;
		// New mean: (0.9 + 0.5) / 2 = 0.7
		expect(a.meanTask).toBeCloseTo(0.7, 5);
	});

	it('does NOT drop tasks by language filter — that is now handled server-side', () => {
		// The backend re-runs the summary scoped to the picked languages via
		// `?languages=` on /scores; the client trusts whatever task list the
		// new summary carries. Filtering tasks client-side by language would
		// drift wrong while the debounced refetch is in flight (it would
		// re-apply the new filter to the OLD summary's per-task slots).
		filters.setAll('languages', ['eng-Latn'], true);
		const out = applyFilters(fixtureSummary());
		expect(out.tasks).toEqual(['T1', 'T2', 'T3']);
	});
});

describe('applyFilters: custom-group narrowing', () => {
	it('passes scoresByCustomGroup and customGroupings through unchanged when nothing is filtered', () => {
		const out = applyFilters(fixtureSummary());
		expect(out.customGroupings).toEqual(CUSTOM_GROUPING_FIXTURE);
		const a = out.rows.find((r) => r.model.name === 'org/A')!;
		// G1 = mean(T1, T2) = (0.9 + 0.5) / 2 = 0.7; G2 = T3 = 0.6.
		expect(a.scoresByCustomGroup).toEqual({ Dim: { G1: 0.7, G2: 0.6 } });
	});

	it('drops a group from customGroupings once every one of its tasks is filtered out', () => {
		filters.setAll('taskTypes', ['Retrieval'], true); // drops T3 (Classification) → G2 empties
		const out = applyFilters(fixtureSummary());
		expect(out.customGroupings).toEqual([
			{ name: 'Dim', groups: [{ label: 'G1', tasks: ['T1', 'T2'], description: null }] }
		]);
		const a = out.rows.find((r) => r.model.name === 'org/A')!;
		expect(a.scoresByCustomGroup!.Dim.G2).toBeUndefined();
		// G1's own tasks (T1, T2) are both still visible, so it recomputes unchanged.
		expect(a.scoresByCustomGroup!.Dim.G1).toBeCloseTo(0.7, 5);
	});

	it('the "tasks" picker narrows a group mean to just the picked tasks within it', () => {
		// Keep T1 and T3, drop T2 -> G1's mean narrows from mean(T1, T2) to
		// just T1; G2 (only ever T3) is untouched.
		filters.setAll('tasks', ['T1', 'T3'], true);
		const out = applyFilters(fixtureSummary());
		expect(out.customGroupings![0].groups.map((g) => g.label)).toEqual(['G1', 'G2']);
		const a = out.rows.find((r) => r.model.name === 'org/A')!;
		// Was 0.7 (mean of T1=0.9, T2=0.5) under no narrowing; now just T1.
		expect(a.scoresByCustomGroup!.Dim.G1).toBeCloseTo(0.9, 5);
		expect(a.scoresByCustomGroup!.Dim.G2).toBeCloseTo(0.6, 5);
	});

	it('nulls a group when the model is missing a score for one of its visible tasks', () => {
		// org/D has no T2 score (didn't run that task) — narrowed to Retrieval,
		// G1 needs both T1+T2, so org/D goes null while org/A still gets a value.
		const summary = fixtureSummary();
		const d = summary.rows.find((r) => r.model.name === 'org/D')!;
		delete d.scoresByTask.T2;
		d.scoresByCustomGroup = customGroupMeans(d.scoresByTask, CUSTOM_GROUPING_FIXTURE);

		filters.setAll('taskTypes', ['Retrieval'], true);
		const out = applyFilters(summary);
		const outA = out.rows.find((r) => r.model.name === 'org/A')!;
		const outD = out.rows.find((r) => r.model.name === 'org/D')!;
		expect(outA.scoresByCustomGroup!.Dim.G1).toBeCloseTo(0.7, 5);
		expect(outD.scoresByCustomGroup?.Dim?.G1).toBeUndefined();
	});

	it('does NOT drop custom groups by language filter — that is handled server-side', () => {
		filters.setAll('languages', ['eng-Latn'], true);
		const out = applyFilters(fixtureSummary());
		expect(out.customGroupings).toEqual(CUSTOM_GROUPING_FIXTURE);
	});
});

describe('applyFilters: tasksComplete=false (scoped) groups are frozen, not recomputed or dropped', () => {
	// A scoped group's declared tasks is empty by construction (mirrors
	// CustomGroupSchema.tasksComplete), so it never gets a bucket and would
	// otherwise read as "zero visible tasks" and get dropped.
	const SCOPED_GROUPING: CustomGrouping = {
		name: 'ScopedDim',
		groups: [{ label: 'GScoped', tasks: [], description: null, tasksComplete: false }]
	};
	const MIXED_GROUPING: CustomGrouping = {
		name: 'MixedDim',
		groups: [
			{ label: 'MComplete', tasks: ['T1'], description: null },
			{ label: 'MScoped', tasks: [], description: null, tasksComplete: false }
		]
	};

	function fixtureSummaryWithScopedGroups(): BenchmarkSummary {
		const summary = fixtureSummary();
		return {
			...summary,
			customGroupings: [...summary.customGroupings!, SCOPED_GROUPING, MIXED_GROUPING],
			rows: summary.rows.map((r) => ({
				...r,
				scoresByCustomGroup: {
					...r.scoresByCustomGroup,
					// Distinct per-row sentinel so a wrong-row bug wouldn't slip
					// past a coincidental match.
					ScopedDim: { GScoped: r.rank * 0.111 },
					MixedDim: { MComplete: r.rank * 0.222, MScoped: r.rank * 0.333 }
				}
			}))
		};
	}

	it('stays present in customGroupings even when a filter would otherwise empty its bucket', () => {
		filters.setAll('taskTypes', ['Retrieval'], true); // drops T3 -> Dim's G2 empties too
		const out = applyFilters(fixtureSummaryWithScopedGroups());
		const dimNames = out.customGroupings!.map((d) => d.name);
		expect(dimNames).toContain('ScopedDim');
		const scopedDim = out.customGroupings!.find((d) => d.name === 'ScopedDim')!;
		expect(scopedDim.groups.map((g) => g.label)).toEqual(['GScoped']);
		// Dim's G2 (a genuinely empty, non-scoped group) still drops as before.
		const dim = out.customGroupings!.find((d) => d.name === 'Dim')!;
		expect(dim.groups.map((g) => g.label)).toEqual(['G1']);
	});

	it("freezes a scoped group's score at the server value instead of recomputing it", () => {
		const unfiltered = fixtureSummaryWithScopedGroups();
		const a = unfiltered.rows.find((r) => r.model.name === 'org/A')!;
		const frozenValue = a.scoresByCustomGroup!.ScopedDim.GScoped;

		filters.setAll('taskTypes', ['Retrieval'], true);
		const out = applyFilters(fixtureSummaryWithScopedGroups());
		const outA = out.rows.find((r) => r.model.name === 'org/A')!;
		expect(outA.scoresByCustomGroup!.ScopedDim.GScoped).toBe(frozenValue);
	});

	it('recomputes a complete group but freezes an incomplete group within the same dimension', () => {
		const unfiltered = fixtureSummaryWithScopedGroups();
		const a = unfiltered.rows.find((r) => r.model.name === 'org/A')!;
		const frozenValue = a.scoresByCustomGroup!.MixedDim.MScoped;

		filters.setAll('taskTypes', ['Retrieval'], true); // T1, T2 visible
		const out = applyFilters(fixtureSummaryWithScopedGroups());
		const outA = out.rows.find((r) => r.model.name === 'org/A')!;
		// MComplete's declared tasks = ['T1'], unaffected by the T3 drop ->
		// recomputes to org/A's T1 score (0.9), not frozen.
		expect(outA.scoresByCustomGroup!.MixedDim.MComplete).toBeCloseTo(0.9, 5);
		expect(outA.scoresByCustomGroup!.MixedDim.MScoped).toBe(frozenValue);
	});
});

describe('applyFilters: model-row narrowing', () => {
	it('model-type chips intersect on .modelType', () => {
		filters.setAll('modelTypes', ['sparse'], true);
		const out = applyFilters(fixtureSummary());
		expect(out.rows.map((r) => r.model.name)).toEqual(['org/B']);
	});

	it('only_zero_shot drops models with zeroShotPct != 100', () => {
		filters.zeroShot = 'only_zero_shot';
		const out = applyFilters(fixtureSummary());
		// D has zeroShotPct = -1; A/B/C all default to 100 in the fixture.
		expect(out.rows.map((r) => r.model.name).sort()).toEqual(['org/A', 'org/B', 'org/C']);
	});

	it('remove_unknown drops only the -1 sentinel', () => {
		filters.zeroShot = 'remove_unknown';
		const out = applyFilters(fixtureSummary());
		expect(out.rows.find((r) => r.model.name === 'org/D')).toBeUndefined();
		expect(out.rows.find((r) => r.model.name === 'org/A')).toBeDefined();
	});

	it('name query matches against name, displayName, and org', () => {
		filters.nameQuery = 'A';
		const out = applyFilters(fixtureSummary());
		// Substring "A" matches displayName="A" of org/A; "org" matches every row.
		// We narrow with a distinctive token to keep the assertion tight.
		expect(out.rows.length).toBeGreaterThan(0);

		filters.nameQuery = 'nonexistent-substring-xyz';
		const empty = applyFilters(fixtureSummary());
		expect(empty.rows).toHaveLength(0);
	});
});

describe('applyFilters: Pareto frontier', () => {
	// Every fixture model has 1B active params, so the frontier is simply the
	// top Mean (Task) among the rows that survive the filters.
	it('marks the best model of the filtered set', () => {
		const out = applyFilters(fixtureSummary());
		expect([...out.paretoModels!]).toEqual(['org/B']);
	});

	it('recomputes over the rows the sidebar filters keep', () => {
		filters.setAll('modelTypes', ['dense'], true); // drops sparse org/B
		const out = applyFilters(fixtureSummary());
		expect([...out.paretoModels!]).toEqual(['org/A']);
	});

	it('uses the recomputed mean when the task set narrows', () => {
		// T1 alone: A 0.9 beats B 0.7.
		filters.setAll('tasks', ['T1'], true);
		const out = applyFilters(fixtureSummary());
		expect([...out.paretoModels!]).toEqual(['org/A']);
	});

	it('attaches each frontier model size range, also ignoring the name search', () => {
		// Search hides org/B, but its range is still computed from the full
		// filtered set, so it isn't cut short by what the search hid.
		filters.nameQuery = 'org/a';
		const out = applyFilters(fixtureSummary());
		expect(Object.fromEntries(out.paretoRanges!)).toEqual({ 'org/B': { fromB: 1, toB: null } });
	});

	it('ignores the name search, like rank does', () => {
		// Searching for A hides B, which dominates it; A must not become Pareto.
		filters.nameQuery = 'org/a';
		const out = applyFilters(fixtureSummary());
		expect(out.rows.map((r) => r.model.name)).toEqual(['org/A']);
		expect([...out.paretoModels!]).toEqual(['org/B']);
	});
});

describe('applyFilters: score picked in the table header', () => {
	// Per-task Borda points (models beaten): T1 A3 D2 B1 C0, T2 B3 C2 D1 A0,
	// T3 B3 A2 C1 D0 → B 7, A 5, C 3, D 3.
	it('attaches Borda points to every row in the full view', () => {
		const out = applyFilters(fixtureSummary());
		const pts = Object.fromEntries(out.rows.map((r) => [r.model.name, r.bordaPoints]));
		expect(pts).toEqual({ 'org/A': 5, 'org/B': 7, 'org/C': 3, 'org/D': 3 });
	});

	function withBt(bt: Record<string, number | null>): BenchmarkSummary {
		const s = fixtureSummary();
		return { ...s, rows: s.rows.map((r) => ({ ...r, btScore: bt[r.model.name] })) };
	}

	it('re-ranks by the picked score, rows without one last', () => {
		const s = withBt({ 'org/A': 1100, 'org/B': 1000, 'org/C': null, 'org/D': 1050 });
		const out = applyFilters(s, 'btScore');
		expect(out.rows.map((r) => [r.model.name, r.rank])).toEqual([
			['org/A', 1],
			['org/D', 2],
			['org/B', 3],
			['org/C', 4]
		]);
	});

	it('computes the Pareto tag over the picked score', () => {
		// Every fixture model has 1B active params, so the frontier is the top score.
		const s = withBt({ 'org/A': 1100, 'org/B': 1000, 'org/C': 900, 'org/D': 1050 });
		expect([...applyFilters(s, 'btScore').paretoModels!]).toEqual(['org/A']);
		expect([...applyFilters(s, 'borda').paretoModels!]).toEqual(['org/B']);
	});

	it('keeps BT scores from the API when filters narrow the tasks', () => {
		const s = withBt({ 'org/A': 1100, 'org/B': 1000, 'org/C': 900, 'org/D': 1050 });
		filters.setAll('tasks', ['T2'], true);
		const out = applyFilters(s, 'btScore');
		expect(out.rows.map((r) => r.btScore)).toEqual([1100, 1050, 1000, 900]);
	});

	it('shows no BT / Borda score for partially evaluated rows and ranks them last', () => {
		// D has no T3 result (the API leaves its means null).
		const base = withBt({ 'org/A': 1100, 'org/B': 1000, 'org/C': 900, 'org/D': 1200 });
		const s = {
			...base,
			rows: base.rows.map((r) =>
				r.model.name === 'org/D'
					? {
							...r,
							scoresByTask: { T1: 0.8, T2: 0.6 },
							meanTask: null,
							meanTaskType: null
						}
					: r
			)
		};
		const out = applyFilters(s, 'btScore');
		const d = out.rows.find((r) => r.model.name === 'org/D')!;
		// Highest raw BT, but partial: below every fully evaluated model.
		expect(out.rows.map((r) => r.model.name)).toEqual(['org/A', 'org/B', 'org/C', 'org/D']);
		expect(d.rank).toBe(4);
		expect(scoreOf(d, 'btScore')).toBeNull();
		expect(scoreOf(d, 'borda')).toBeNull();
		// Not on the Pareto frontier: it has no score to place it by.
		expect([...out.paretoModels!]).toEqual(['org/A']);

		// Narrowed to tasks D did run: its Borda counts again, BT (fitted on the
		// whole benchmark) stays hidden.
		filters.setAll('tasks', ['T1', 'T2'], true);
		const narrowed = applyFilters(s, 'btScore').rows.find((r) => r.model.name === 'org/D')!;
		expect(scoreOf(narrowed, 'borda')).not.toBeNull();
		expect(scoreOf(narrowed, 'btScore')).toBeNull();
	});

	it('keeps ranks under a name search', () => {
		const s = withBt({ 'org/A': 1000, 'org/B': 1100, 'org/C': 900, 'org/D': 1050 });
		filters.nameQuery = 'org/a';
		const out = applyFilters(s, 'btScore');
		expect(out.rows.map((r) => [r.model.name, r.rank])).toEqual([['org/A', 3]]);
		expect([...out.paretoModels!]).toEqual(['org/B']);
	});
});

describe('inParamRange', () => {
	it.each([
		[0.5, 100, 1000, true], // 500M in 100M–1B
		[0.05, 100, 1000, false],
		[2, 100, 1000, false],
		[null, 1, 1_000_000, false], // unsized never passes an active range
		[0, 1, 1_000_000, false]
	])('%s B in [%s, %s] M → %s', (b, lo, hi, expected) => {
		expect(inParamRange(b, lo, hi)).toBe(expected);
	});
});
