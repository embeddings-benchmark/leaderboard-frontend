import type { BenchmarkSummary, SummaryMetric, SummaryRow, TaskMeta } from '$lib/types';

/**
 * Scores and ranks a benchmark's rows over a subset of its tasks, following
 * the same rules as the backend (`mteb/benchmarks/_create_table.py`). With
 * every task selected the result must equal the API's own scores and ranks.
 */

/** Tasks that count towards the means and the rank (RTEB: only public ones). */
export function rankedTasks(summary: BenchmarkSummary, tasks: readonly string[]): string[] {
	if (!summary.rankedTasks?.length) return [...tasks];
	const ranked = new Set(summary.rankedTasks);
	return tasks.filter((t) => ranked.has(t));
}

/** Mean of `values`, or `null` when it's empty or any value is missing. */
export function strictMean(values: readonly (number | null | undefined)[]): number | null {
	let sum = 0;
	for (const v of values) {
		if (v == null || !Number.isFinite(v)) return null;
		sum += v;
	}
	return values.length > 0 ? sum / values.length : null;
}

/** Mean of the values that are present, or `null` when there are none. */
export function lenientMean(values: readonly (number | null | undefined)[]): number | null {
	return strictMean(values.filter((v) => v != null && Number.isFinite(v)));
}

/** Share of `tasks` the model wasn't trained on; -1 when that's unknown. */
export function zeroShotPct(row: SummaryRow, tasks: readonly string[]): number {
	if (row.zeroShotPct === -1 || tasks.length === 0) return -1;
	const trainedOn = new Set(row.trainedOnTasks ?? []);
	const overlap = tasks.filter((t) => trainedOn.has(t)).length;
	// Truncated, not rounded, like the backend's `int()`.
	return Math.trunc(100 - 100 * (overlap / tasks.length));
}

/**
 * 1-based ranks of `sorted`, where `tied` neighbours share the lowest rank
 * (1, 1, 3).
 */
export function competitionRanks<T>(
	sorted: readonly T[],
	tied: (a: T, b: T) => boolean
): Map<T, number> {
	const ranks = new Map<T, number>();
	let rank = 0;
	sorted.forEach((item, i) => {
		if (i === 0 || !tied(sorted[i - 1], item)) rank = i + 1;
		ranks.set(item, rank);
	});
	return ranks;
}

/**
 * Renumber `rows` after some were hidden, keeping their order by rank. The
 * rows don't have to be sorted by rank: HUME sorts them by Mean (Subset).
 */
export function renumber(rows: readonly SummaryRow[]): SummaryRow[] {
	const byRank = [...rows].sort((a, b) => a.rank - b.rank);
	const ranks = competitionRanks(byRank, (a, b) => a.rank === b.rank);
	return rows.map((row) => ({ ...row, rank: ranks.get(row)! }));
}

/** Borda points per row; tied rows share the average of their ranks. */
function bordaPoints(
	rows: readonly SummaryRow[],
	columns: readonly ((row: SummaryRow) => number | undefined)[]
): Map<SummaryRow, number> {
	const points = new Map<SummaryRow, number>(rows.map((r) => [r, 0]));
	for (const column of columns) {
		const scored: { row: SummaryRow; v: number }[] = [];
		for (const row of rows) {
			const v = column(row);
			if (v !== undefined && Number.isFinite(v)) scored.push({ row, v });
		}
		scored.sort((a, b) => b.v - a.v);
		for (let start = 0; start < scored.length; ) {
			let end = start + 1;
			while (end < scored.length && scored[end].v === scored[start].v) end++;
			const p = rows.length - (start + 1 + end) / 2;
			for (let i = start; i < end; i++) {
				points.set(scored[i].row, points.get(scored[i].row)! + p);
			}
			start = end;
		}
	}
	return points;
}

/** What Borda counts: every (task, subset) cell for HUME, else every task. */
function bordaColumns(
	summary: BenchmarkSummary,
	tasks: readonly string[]
): ((row: SummaryRow) => number | undefined)[] {
	const subsetsByTask = summary.subsetsByTask;
	if (!subsetsByTask) return tasks.map((t) => (row: SummaryRow) => row.scoresByTask[t]);
	return tasks.flatMap((task) =>
		(subsetsByTask[task] ?? []).map(
			(subset) => (row: SummaryRow) => row.scoresBySubset?.[task]?.[subset]
		)
	);
}

/**
 * Borda points of every row scored on one of `tasks`, counted over all of
 * them as `rankRows` does: the Borda Count score the table can show.
 */
export function bordaCount(
	summary: BenchmarkSummary,
	tasks: readonly string[]
): Map<SummaryRow, number> {
	const rows = summary.rows.filter((r) => tasks.some((t) => Number.isFinite(r.scoresByTask[t])));
	return bordaPoints(rows, bordaColumns(summary, tasks));
}

/** Missing values last, otherwise highest first. */
function compareDesc(a: number | null, b: number | null): number {
	if (a === null || b === null) return Number(a === null) - Number(b === null);
	return b - a;
}

export interface RankedRow {
	row: SummaryRow;
	rank: number;
	/** The benchmark's metrics over the selected tasks; a missing score makes them `null`. */
	metrics: Record<SummaryMetric, number | null>;
}

/**
 * Score and rank every row that has a score on one of `tasks`, in display
 * order. Ranks cover all models, so hiding some can't reorder the others.
 *
 * @param tasks the selected tasks, already limited by `rankedTasks`.
 */
export function rankRows(summary: BenchmarkSummary, tasks: readonly string[]): RankedRow[] {
	const metaByName = new Map(summary.tasksMeta.map((t) => [t.name, t]));
	const tasksByType = new Map<string, string[]>();
	for (const t of tasks) {
		const type = metaByName.get(t)?.type ?? '';
		const list = tasksByType.get(type);
		if (list) list.push(t);
		else tasksByType.set(type, [t]);
	}
	const isPublic = (t: string) => metaByName.get(t)?.isPublic !== false;
	const publicTasks = tasks.filter(isPublic);
	const privateTasks = tasks.filter((t) => !isPublic(t));
	const subsetsByTask = summary.subsetsByTask;
	const cells = subsetsByTask
		? tasks.flatMap((task) => (subsetsByTask[task] ?? []).map((subset) => ({ task, subset })))
		: [];

	const rows = summary.rows.filter((r) => tasks.some((t) => Number.isFinite(r.scoresByTask[t])));
	const metricsOf = (row: SummaryRow): RankedRow['metrics'] => {
		const meanOver = (names: readonly string[]) =>
			strictMean(names.map((t) => row.scoresByTask[t]));
		return {
			mean_task: meanOver(tasks),
			mean_task_type: strictMean([...tasksByType.values()].map(meanOver)),
			mean_public: meanOver(publicTasks),
			mean_private: meanOver(privateTasks),
			mean_subset: strictMean(cells.map(({ task, subset }) => row.scoresBySubset?.[task]?.[subset]))
		};
	};
	const scored = rows.map((row) => ({ row, metrics: metricsOf(row) }));

	const sortBy = summary.sortBy ?? [];
	if (sortBy.length > 0) {
		// The backend numbers these rows 1..N without ties. The sort is stable,
		// so equal rows keep the API's order.
		scored.sort((a, b) => {
			for (const metric of sortBy) {
				const order = compareDesc(a.metrics[metric], b.metrics[metric]);
				if (order !== 0) return order;
			}
			return a.row.rank - b.row.rank;
		});
		return scored.map((s, i) => ({ ...s, rank: i + 1 }));
	}

	const points = bordaPoints(rows, bordaColumns(summary, tasks));
	const pointsOf = (s: { row: SummaryRow }) => points.get(s.row)!;
	scored.sort(
		(a, b) => pointsOf(b) - pointsOf(a) || compareDesc(a.metrics.mean_task, b.metrics.mean_task)
	);
	const ranks = competitionRanks(scored, (a, b) => pointsOf(a) === pointsOf(b));
	const ranked = scored.map((s) => ({ ...s, rank: ranks.get(s)! }));
	// HUME: ranked by Borda count, but shown by Mean (Subset).
	if (subsetsByTask) {
		ranked.sort((a, b) => compareDesc(a.metrics.mean_subset, b.metrics.mean_subset));
	}
	return ranked;
}

/** Column name of the metric that `meanTask` holds. */
export function primaryMetricLabel(summary: Pick<BenchmarkSummary, 'primaryMetric'>): string {
	switch (summary.primaryMetric) {
		case 'mean_task_type':
			return 'Mean (TaskType)';
		case 'mean_subset':
			return 'Mean (Subset)';
		case 'mean_public':
			return 'Mean (Public)';
		case 'mean_private':
			return 'Mean (Private)';
		default:
			return 'Mean (Task)';
	}
}

/**
 * The task types of `tasks`. The sidebar reads them from the tasks, not from
 * the summary's `taskTypes`, which the API fills only when it has per-type
 * results (empty for ViDoRe v3, so its filter showed "Task type 0/0").
 */
export function taskTypesFor(tasks: readonly Pick<TaskMeta, 'type'>[]): Set<string> {
	return new Set(tasks.map((t) => t.type).filter(Boolean));
}
