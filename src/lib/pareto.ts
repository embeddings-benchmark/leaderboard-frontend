import type { SummaryRow } from '$lib/types';
import { fmtParamsCompact, rowId } from '$lib/format';

/** Reads the y value (higher is better) a frontier is computed over. */
export type ScoreFn = (row: SummaryRow) => number | null | undefined;
/** Reads the x value (lower is better) a frontier is computed over. */
export type SizeFn = (row: SummaryRow) => number | null | undefined;

const meanTaskOf: ScoreFn = (r) => r.meanTask;
const activeParamsOf: SizeFn = (r) => r.activeParamsB;

/**
 * Pareto frontier over (size ↓, score ↑). Defaults to active parameters and
 * Mean (Task); the benchmark page passes the score picked in the table header.
 * A model is on the frontier when no other model scores higher with the same
 * or smaller size, or scores the same with a smaller one. Exact ties on both
 * axes keep every tied row.
 *
 * Rows missing either value (proprietary models without a param count,
 * partial-coverage rows with a `null` mean) can't be placed, so they are
 * neither on the frontier nor able to dominate anything.
 *
 * Returns the frontier rows' `rowId`s — the same key `pinnedModels` uses —
 * so each experiment variant is placed on its own, not merged with the base
 * model that shares its `model.name`.
 */
export function paretoFrontier(
	rows: readonly SummaryRow[],
	score: ScoreFn = meanTaskOf,
	size: SizeFn = activeParamsOf
): Set<string> {
	const eligible = placed(rows, score, size);
	// Ascending size, best score first within a size, so the first row of each
	// equal-size group carries that group's max.
	eligible.sort((a, b) => a.x - b.x || b.y - a.y);

	const out = new Set<string>();
	// Best score among strictly smaller models.
	let bestSmaller = -Infinity;
	let i = 0;
	while (i < eligible.length) {
		const x = eligible[i].x;
		const groupBest = eligible[i].y;
		for (; i < eligible.length && eligible[i].x === x; i++) {
			const p = eligible[i];
			if (p.y === groupBest && p.y > bestSmaller) out.add(rowId(p.row));
		}
		bestSmaller = Math.max(bestSmaller, groupBest);
	}
	return out;
}

interface Placed {
	row: SummaryRow;
	x: number;
	y: number;
}

function placed(rows: readonly SummaryRow[], score: ScoreFn, size: SizeFn): Placed[] {
	const out: Placed[] = [];
	for (const row of rows) {
		const x = size(row);
		const y = score(row);
		if (x != null && y != null && Number.isFinite(x) && Number.isFinite(y)) out.push({ row, x, y });
	}
	return out;
}

/**
 * The size budgets (in billions of parameters) for which a frontier model is
 * the best pick: from its own size up to — not including — the next larger
 * frontier model's size. `toB` is `null` for the largest, whose range is
 * open-ended. Equal-size frontier models share a range.
 */
export interface ParetoRange {
	fromB: number;
	toB: number | null;
}

/** `paretoFrontier`'s rows (by `rowId`), each with its `ParetoRange`. */
export function paretoRanges(
	rows: readonly SummaryRow[],
	frontier: ReadonlySet<string>,
	size: SizeFn = activeParamsOf
): Map<string, ParetoRange> {
	const onFrontier = rows.filter((r) => size(r) != null && frontier.has(rowId(r)));
	const sizes = [...new Set(onFrontier.map((r) => size(r) as number))].sort((a, b) => a - b);
	const out = new Map<string, ParetoRange>();
	for (const r of onFrontier) {
		const x = size(r) as number;
		const next = sizes[sizes.indexOf(x) + 1];
		out.set(rowId(r), { fromB: x, toB: next ?? null });
	}
	return out;
}

/** Active-param count for display. `fmtParamsCompact` renders 0 as '—', but
 *  a static model's 0 active params is a real value here. */
export function fmtActiveParams(b: number): string {
	return b === 0 ? '0 M' : fmtParamsCompact(b, ' ');
}

/** "3.6 B–6.9 B" or, for the largest frontier model, "25.6 B+". */
export function fmtParetoRange(range: ParetoRange): string {
	const from = fmtActiveParams(range.fromB);
	return range.toB == null ? `${from}+` : `${from}–${fmtActiveParams(range.toB)}`;
}

/** Whether the row has both values needed to place it on the frontier. */
export function isParetoEligible(
	row: SummaryRow,
	score: ScoreFn = meanTaskOf,
	size: SizeFn = activeParamsOf
): boolean {
	return size(row) != null && score(row) != null;
}

export type DatedRow = SummaryRow & {
	model: SummaryRow['model'] & { releaseDate: string };
};

/** Rows with both a release date and a score, oldest first. */
export function datedRows(rows: readonly SummaryRow[], score: ScoreFn = meanTaskOf): DatedRow[] {
	return rows
		.filter((r): r is DatedRow => !!r.model.releaseDate && score(r) != null)
		.sort(
			(a, b) => new Date(a.model.releaseDate).getTime() - new Date(b.model.releaseDate).getTime()
		);
}

/**
 * The over-time frontier's corners: models that beat every earlier release on
 * the score — the time-axis counterpart of `paretoFrontier`. Takes
 * `datedRows` output (oldest first).
 */
export function recordSetters(dated: readonly DatedRow[], score: ScoreFn = meanTaskOf): DatedRow[] {
	const out: DatedRow[] = [];
	let best = -Infinity;
	for (const r of dated) {
		const v = score(r) as number;
		if (v > best) {
			out.push(r);
			best = v;
		}
	}
	return out;
}

/** `null` when the row lacks the size or score needed to place it. */
export function paretoStatus(
	row: SummaryRow,
	frontier: ReadonlySet<string> | undefined,
	score: ScoreFn = meanTaskOf
): boolean | null {
	if (!frontier || !isParetoEligible(row, score)) return null;
	return frontier.has(rowId(row));
}
