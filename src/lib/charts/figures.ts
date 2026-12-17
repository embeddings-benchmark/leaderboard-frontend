import type { BenchmarkSummary, SummaryRow } from '$lib/types';
import { experimentLabel, fmtParamsCompact, rowId } from '$lib/format';
import { datedRows, paretoFrontier, recordSetters, type SizeFn } from '$lib/pareto';
import { fmtScore, scoreFn, scoreOf, scoreLabel, type ScoreKey } from '$lib/score';
import type { SizeAxis } from '$lib/stores/score.svelte';

// Frontier line colour, exported so the line joining each tab's side panel
// dots matches its chart. Blue like the frontier points it connects; the
// other models are grey. Charts are plain SVG, so CSS variables work directly
// and follow light/dark.
export const SIZE_FRONTIER_COLOR = 'var(--primary)';
export const TIME_FRONTIER_COLOR = 'var(--primary)';

/** One model on a scatter chart. */
export interface ScatterPoint {
	/** `rowId` — unique per experiment variant. */
	id: string;
	/** Canonical `org/name`, for the model-page link. */
	name: string;
	label: string;
	/** Experiment kwargs label for variant rows (`''` for base rows). */
	variant: string;
	/** Log axis: parameter count; time axis: epoch ms (UTC). */
	x: number;
	y: number;
	/** Elo's 95% interval `[low, high]` (plotted units); absent for other scores. */
	ci?: [number, number];
	/** On the plotted frontier: drawn full strength, the rest muted. */
	frontier: boolean;
	/** Off the frontier, but its 95% interval reaches it (Elo only): light blue. */
	tied?: boolean;
	/** For a tied point: the frontier's score at its x, where the whisker meets it. */
	tieY?: number;
	pinned: boolean;
	/** Tooltip rows under the name. */
	details: [string, string][];
}

/**
 * Chart-library-free spec for `ScatterChart.svelte`: the points, a step
 * frontier through `frontier` (data coordinates, sorted by x) and an optional
 * horizontal reference line.
 */
export interface ScatterSpec {
	x: { kind: 'log' | 'time'; title: string; subtitle?: string };
	y: { title: string; format: (v: number) => string };
	points: ScatterPoint[];
	frontier: [number, number][];
	reference: { y: number; label: string } | null;
}

const fmtInt = (v: number) => Math.round(v).toLocaleString('en-US');

const isMean = (key: ScoreKey) => key === 'meanTask' || key === 'meanTaskType';

/** Plotted y value: means as percentages, BT / Borda as-is. */
export function plotScore(row: SummaryRow, key: ScoreKey): number | null {
	const v = scoreOf(row, key);
	if (v == null) return null;
	return isMean(key) ? v * 100 : v;
}

/** Y-axis tick / label format for a plotted value of `key`. */
function yFormat(key: ScoreKey): (v: number) => string {
	return isMean(key)
		? (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))
		: (v) => Math.round(v).toLocaleString('en-US');
}

/** Highest score for `key` among closed-weights rows, or `null` when there are none. */
export function bestProprietaryRow(
	summary: BenchmarkSummary,
	key: ScoreKey = 'meanTask'
): SummaryRow | null {
	let best: SummaryRow | null = null;
	let bestV = -Infinity;
	for (const r of summary.rows) {
		const v = scoreOf(r, key);
		if (r.model.openWeights || v == null) continue;
		if (v > bestV) {
			best = r;
			bestV = v;
		}
	}
	return best;
}

export function sizeOf(axis: SizeAxis): SizeFn {
	return axis === 'total' ? (r) => r.totalParamsB : (r) => r.activeParamsB;
}

/**
 * The plotted Perf × Size frontier: (`axis` parameters ↓, `key` ↑), smallest
 * first. Unlike the table's Pareto tag (always active parameters), this
 * follows the chart's x axis.
 */
export function sizeFrontierRows(
	summary: BenchmarkSummary,
	key: ScoreKey,
	axis: SizeAxis
): SummaryRow[] {
	const size = sizeOf(axis);
	const ids = paretoFrontier(summary.rows, scoreFn(key), size);
	return summary.rows
		.filter((r) => ids.has(rowId(r)))
		.sort(
			(a, b) =>
				(size(a) as number) - (size(b) as number) || (scoreOf(b, key) ?? 0) - (scoreOf(a, key) ?? 0)
		);
}

function point(
	r: SummaryRow,
	key: ScoreKey,
	x: number,
	frontier: boolean,
	pinned: ReadonlySet<string>,
	details: [string, string][],
	label: string
): ScatterPoint {
	const id = rowId(r);
	const ci: [number, number] | undefined =
		key === 'btScore' && r.btScoreLow != null && r.btScoreHigh != null
			? [r.btScoreLow, r.btScoreHigh]
			: undefined;
	const value = fmtScore(scoreOf(r, key), key);
	return {
		id,
		name: r.model.name,
		label: r.model.displayName,
		variant: experimentLabel(r.experiments),
		x,
		y: plotScore(r, key) as number,
		ci,
		frontier,
		pinned: pinned.has(id),
		// Elo with its interval: `1182 (1165–1199)`.
		details: [[label, ci ? `${value} (${fmtInt(ci[0])}–${fmtInt(ci[1])})` : value], ...details]
	};
}

/**
 * Marks the points that are statistically tied with the frontier: not on it,
 * but their 95% interval reaches the frontier's score at their x (the best
 * score of any model that size or smaller / released by then). Elo only; the
 * other scores have no interval. `frontier` is sorted by x.
 */
export function markTies(points: ScatterPoint[], frontier: readonly [number, number][]): void {
	for (const p of points) {
		if (p.frontier || !p.ci) continue;
		let at: number | undefined;
		for (const [x, y] of frontier) {
			if (x > p.x) break;
			at = y;
		}
		if (at !== undefined && p.ci[1] >= at) {
			p.tied = true;
			p.tieY = at;
			p.details.push(['Frontier', 'Tied (95% interval)']);
		}
	}
}

export function performanceSizePlot(
	summary: BenchmarkSummary,
	pinned: ReadonlySet<string> = new Set(),
	key: ScoreKey = 'meanTask',
	axis: SizeAxis = 'active'
): ScatterSpec {
	const size = sizeOf(axis);
	const rows = summary.rows.filter((r) => size(r) != null && scoreOf(r, key) != null);
	const frontierRows = sizeFrontierRows(summary, key, axis);
	const frontierIds = new Set(frontierRows.map(rowId));

	// Static/model2vec models are entirely a lookup table, so their reported
	// active-parameter count is legitimately 0 (n_parameters -
	// n_embedding_parameters). A log-scale axis can't place a point at 0, so
	// clamp to 1 param — they still show up, pinned to the left edge.
	const xOf = (r: SummaryRow) => Math.max((size(r) as number) * 1e9, 1);
	const label = scoreLabel(key, summary);

	const points = rows.map((r) =>
		point(
			r,
			key,
			xOf(r),
			frontierIds.has(rowId(r)),
			pinned,
			[
				['Active parameters', fmtParamsCompact(r.activeParamsB, ' ')],
				['Total parameters', fmtParamsCompact(r.totalParamsB, ' ')],
				['Embedding dim', r.embeddingDim != null ? r.embeddingDim.toLocaleString('en-US') : '—'],
				['Rank', String(r.rank)]
			],
			label
		)
	);

	// Proprietary models rarely publish a param count, so most can't be placed
	// on the x-axis. A dashed reference line at the best one's score keeps them
	// in the comparison.
	const bestProprietary = bestProprietaryRow(summary, key);
	const reference = bestProprietary
		? {
				y: plotScore(bestProprietary, key) as number,
				label: `Best proprietary: ${bestProprietary.model.displayName} (${fmtScore(
					scoreOf(bestProprietary, key),
					key
				)})`
			}
		: null;

	const frontier = frontierRows.map(
		(r) => [xOf(r), plotScore(r, key) as number] as [number, number]
	);
	markTies(points, frontier);

	return {
		x: {
			kind: 'log',
			title: axis === 'total' ? 'Total parameters' : 'Active parameters',
			subtitle: axis === 'total' ? '~Memory (log scale)' : '~Runtime (log scale)'
		},
		y: { title: scoreLabel(key, summary), format: yFormat(key) },
		points,
		frontier,
		reference
	};
}

export function performanceOverTimePlot(
	summary: BenchmarkSummary,
	pinned: ReadonlySet<string> = new Set(),
	key: ScoreKey = 'meanTask'
): ScatterSpec {
	const score = scoreFn(key);
	const dated = datedRows(summary.rows, score);
	const records = recordSetters(dated, score);
	const recordIds = new Set(records.map(rowId));
	const t = (date: string) => Date.parse(date);
	const label = scoreLabel(key, summary);

	const points = dated.map((r) =>
		point(
			r,
			key,
			t(r.model.releaseDate),
			recordIds.has(rowId(r)),
			pinned,
			[['Released', r.model.releaseDate]],
			label
		)
	);
	// Step line through each new best, held flat to the latest release.
	const frontier: [number, number][] = records.map((r) => [
		t(r.model.releaseDate),
		plotScore(r, key) as number
	]);
	const last = dated[dated.length - 1];
	if (frontier.length && t(last.model.releaseDate) > frontier[frontier.length - 1][0]) {
		frontier.push([t(last.model.releaseDate), frontier[frontier.length - 1][1]]);
	}
	markTies(points, frontier);

	return {
		x: { kind: 'time', title: 'Release date' },
		y: { title: scoreLabel(key, summary), format: yFormat(key) },
		points,
		frontier,
		reference: null
	};
}
