// The aggregate score the benchmark page ranks by, picked in the "Rank by"
// select in the benchmark page's toolbar. One choice drives the rank column, the row order,
// the Pareto tag and both frontier charts.

import type { BenchmarkSummary, SummaryRow } from '$lib/types';
import { fmtPct } from '$lib/format';
import { primaryMetricLabel } from '$lib/ranking';
import type { ScoreFn } from '$lib/pareto';

export type ScoreKey = 'btScore' | 'borda' | 'meanTask' | 'meanTaskType';

/** Picked when the URL names none, or names one this benchmark lacks. */
export const DEFAULT_SCORE: ScoreKey = 'btScore';

export interface ScoreOption {
	key: ScoreKey;
	label: string;
	/** One-line description: the score column header's tooltip, which ends in
	 *  "Learn more" for the full explanation (`ScoreExplainer`). */
	info: string;
}

export const SCORE_OPTIONS: readonly ScoreOption[] = [
	{
		key: 'btScore',
		label: 'Elo',
		info: 'How often a model scores higher than the others, task by task. A model 100 points ahead of another scores higher on about 64% of tasks; 200 points ahead, about 76%; 400 points ahead, about 91%. Uncertainty is shown as the 95% confidence interval. Fitted on the whole benchmark, so filters don’t change it.'
	},
	{
		key: 'borda',
		label: 'Borda',
		info: 'On every visible task, a model earns a point for each model it beats; the points are summed. Rewards doing well across the board.'
	},
	{
		key: 'meanTask',
		label: 'Mean (Task)',
		info: 'The average of the model’s scores over every task. Simple, but one large gap can outweigh wins on many other tasks.'
	},
	{
		key: 'meanTaskType',
		label: 'Mean (TaskType)',
		info: 'The average per task type (Classification, Retrieval, …), then averaged across the types, so each type counts equally. A type with few tasks weighs as much as one with many, and one large gap can outweigh many wins.'
	}
];

/**
 * Label of `key` on this benchmark: `meanTask` holds the benchmark's primary
 * metric, so HUME's reads "Mean (Subset)".
 */
export function scoreLabel(
	key: ScoreKey,
	summary?: Pick<BenchmarkSummary, 'primaryMetric'>
): string {
	if (key === 'meanTask' && summary) return primaryMetricLabel(summary);
	return scoreOption(key).label;
}

const MEAN_SUBSET_INFO =
	'The average of the model’s scores over every task and subset (e.g. language), each with the same weight. Simple, but one large gap can outweigh wins on many others.';

/** One-line description of `key` on this benchmark. */
export function scoreInfo(
	key: ScoreKey,
	summary?: Pick<BenchmarkSummary, 'primaryMetric'>
): string {
	if (key === 'meanTask' && summary?.primaryMetric === 'mean_subset') return MEAN_SUBSET_INFO;
	return scoreOption(key).info;
}

export function isScoreKey(v: string | null | undefined): v is ScoreKey {
	return SCORE_OPTIONS.some((o) => o.key === v);
}

export function scoreOption(key: ScoreKey): ScoreOption {
	return SCORE_OPTIONS.find((o) => o.key === key) ?? SCORE_OPTIONS[0];
}

/**
 * The row's raw value for `key`, partial evaluations included. Only ranking
 * uses it; everything shown (cells, charts, Pareto) goes through `scoreOf`.
 */
export function rankValueOf(row: SummaryRow, key: ScoreKey): number | null {
	switch (key) {
		case 'btScore':
			return row.btScore ?? null;
		case 'borda':
			return row.bordaPoints ?? null;
		case 'meanTask':
			return row.meanTask;
		case 'meanTaskType':
			return row.meanTaskType;
	}
}

/**
 * The row's displayed score for `key`, or `null` when it has none. Partially
 * evaluated models get no score, as the means already do (the API leaves them
 * `null`): a missing task counts as a loss, so their BT / Borda would sit far
 * below fully evaluated peers for lack of results rather than quality. BT
 * checks the whole benchmark (it's fitted on every task), Borda the visible
 * tasks. `unscoredLast` ranks them after every scored model.
 */
export function scoreOf(row: SummaryRow, key: ScoreKey): number | null {
	if (key === 'btScore' && row.coverage?.benchmark === false) return null;
	if (key === 'borda' && row.coverage?.visible === false) return null;
	return rankValueOf(row, key);
}

/** Whether the row has a raw value for `key` but no displayed score. */
export function isPartial(row: SummaryRow, key: ScoreKey): boolean {
	return scoreOf(row, key) == null && rankValueOf(row, key) != null;
}

export function scoreFn(key: ScoreKey): ScoreFn {
	return (row) => scoreOf(row, key);
}

/** Display string: whole numbers for BT / Borda, percent for the means. */
export function fmtScore(v: number | null | undefined, key: ScoreKey): string {
	if (v == null) return '—';
	if (key === 'meanTask' || key === 'meanTaskType') return fmtPct(v);
	return Math.round(v).toLocaleString('en-US');
}

/**
 * Scores this benchmark offers, in menu order. BT needs ratings from the API;
 * the means follow `summary.aggregations`, which already decides whether the
 * table shows them. Borda is always available.
 */
export function availableScores(summary: BenchmarkSummary): ScoreKey[] {
	const aggs = summary.aggregations ?? [];
	return SCORE_OPTIONS.map((o) => o.key).filter((key) => {
		if (key === 'btScore') return summary.rows.some((r) => typeof r.btScore === 'number');
		// HUME's primary metric is Mean (Subset), which `meanTask` then holds.
		if (key === 'meanTask') return aggs.includes('mean_task') || aggs.includes('mean_subset');
		if (key === 'meanTaskType') return aggs.includes('mean_task_type');
		return true;
	});
}

/** `wanted` when the benchmark offers it, else the first offered score. */
export function effectiveScore(wanted: ScoreKey, available: readonly ScoreKey[]): ScoreKey {
	if (available.includes(wanted)) return wanted;
	if (available.includes(DEFAULT_SCORE)) return DEFAULT_SCORE;
	return available[0] ?? 'borda';
}

/**
 * `rows` re-ranked by `key`'s raw value (partial evaluations included): best
 * first, `rank` renumbered (ties share a rank), rows without a value last in
 * their incoming (Borda) order. Called by
 * `applyFilters` before the name search, so searching never renumbers ranks.
 */
export function rankByScore<R extends SummaryRow>(rows: readonly R[], key: ScoreKey): R[] {
	const withValue = rows.map((row, i) => ({ row, v: rankValueOf(row, key), i }));
	withValue.sort((a, b) => {
		if (a.v == null && b.v == null) return a.i - b.i;
		if (a.v == null) return 1;
		if (b.v == null) return -1;
		return b.v - a.v || a.i - b.i;
	});
	let rank = 0;
	return withValue.map(({ row, v }, i) => {
		if (i === 0 || v == null || withValue[i - 1].v !== v) rank = i + 1;
		return row.rank === rank ? row : { ...row, rank };
	});
}

/**
 * Elo only: `rows` (ranked, scored rows first) with `rankRange` set where the
 * 95% intervals allow more than one rank. Best = 1 + the models whose interval
 * lies wholly above this one; worst = the models whose interval reaches this
 * one's lower bound (itself included). Overlap is a conservative test, so the
 * ranges are on the wide side. Other scores have no interval: rows unchanged.
 */
export function rankRanges<R extends SummaryRow>(rows: readonly R[], key: ScoreKey): R[] {
	if (key !== 'btScore') return [...rows];
	const scored = rows.filter(
		(r) => scoreOf(r, key) != null && r.btScoreLow != null && r.btScoreHigh != null
	);
	const lows = scored.map((r) => r.btScoreLow as number).sort((a, b) => a - b);
	const highs = scored.map((r) => r.btScoreHigh as number).sort((a, b) => a - b);
	// Count of sorted values > x / >= x, by binary search.
	const countAbove = (xs: number[], x: number, inclusive: boolean) => {
		let lo = 0;
		let hi = xs.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (inclusive ? xs[mid] < x : xs[mid] <= x) lo = mid + 1;
			else hi = mid;
		}
		return xs.length - lo;
	};
	const inScored = new Set<SummaryRow>(scored);
	return rows.map((r) => {
		if (!inScored.has(r)) return r.rankRange ? { ...r, rankRange: undefined } : r;
		const best = 1 + countAbove(lows, r.btScoreHigh as number, false);
		const worst = countAbove(highs, r.btScoreLow as number, true);
		return worst > best ? { ...r, rankRange: [best, worst] as [number, number] } : r;
	});
}

/**
 * `rows` (ranked) with the rows that have no displayed score for `key` moved
 * below every scored row: partial evaluations first, in their incoming
 * order (by raw value: a lower bound on where they'd land), then rows with no
 * value at all.
 * Ranks are renumbered in that order; ties keep sharing a rank.
 */
export function unscoredLast<R extends SummaryRow>(rows: readonly R[], key: ScoreKey): R[] {
	const tier = (row: R) => (scoreOf(row, key) != null ? 0 : rankValueOf(row, key) != null ? 1 : 2);
	const items = rows.map((row, i) => ({ row, t: tier(row), i }));
	if (items.every((x) => x.t === 0)) return [...rows];
	// Ranks follow (group, incoming rank); ties keep sharing one.
	const byRank = [...items].sort((a, b) => a.t - b.t || a.row.rank - b.row.rank);
	const ranks = new Map<R, number>();
	byRank.forEach((x, i) => {
		const prev = byRank[i - 1];
		ranks.set(
			x.row,
			prev && prev.t === x.t && prev.row.rank === x.row.rank ? ranks.get(prev.row)! : i + 1
		);
	});
	// Rows keep their incoming order within each group (HUME's isn't by rank).
	items.sort((a, b) => a.t - b.t || a.i - b.i);
	return items.map(({ row }) => {
		const rank = ranks.get(row)!;
		return row.rank === rank ? row : { ...row, rank };
	});
}
