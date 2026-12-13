import { describe, expect, it } from 'vitest';
import type { BenchmarkSummary, ModelMeta, SummaryRow } from '$lib/types';
import {
	availableScores,
	effectiveScore,
	fmtScore,
	isPartial,
	rankByScore,
	rankRanges,
	scoreOf,
	unscoredLast
} from './score';

function row(name: string, values: Partial<SummaryRow> = {}, rank = 1): SummaryRow {
	const model = { name, displayName: name, org: '' } as ModelMeta;
	return {
		rank,
		model,
		zeroShotPct: 100,
		activeParamsB: 1,
		totalParamsB: 1,
		embeddingDim: 768,
		maxTokens: 512,
		meanTask: null,
		meanTaskType: null,
		scoresByTask: {},
		scoresByTaskType: {},
		...values
	};
}

function summary(
	rows: SummaryRow[],
	aggregations: BenchmarkSummary['aggregations']
): BenchmarkSummary {
	return { benchmarkName: 'B', taskTypes: [], tasks: [], tasksMeta: [], rows, aggregations };
}

describe('availableScores / effectiveScore', () => {
	it('offers BT only with ratings and the means only when aggregated', () => {
		const withBt = summary([row('a', { btScore: 1000 })], ['mean_task']);
		expect(availableScores(withBt)).toEqual(['btScore', 'borda', 'meanTask']);
		const noBt = summary([row('a')], ['mean_task', 'mean_task_type']);
		expect(availableScores(noBt)).toEqual(['borda', 'meanTask', 'meanTaskType']);
	});

	it('falls back to BT, then the first offered score', () => {
		expect(effectiveScore('meanTaskType', ['btScore', 'borda'])).toBe('btScore');
		expect(effectiveScore('meanTaskType', ['borda', 'meanTask'])).toBe('borda');
		expect(effectiveScore('meanTask', ['borda', 'meanTask'])).toBe('meanTask');
	});
});

describe('rankByScore', () => {
	it('orders best first, shares ranks on ties, puts missing values last in incoming order', () => {
		const rows = [
			row('none-1', { meanTask: null }),
			row('mid', { meanTask: 0.5 }),
			row('top-a', { meanTask: 0.7 }),
			row('none-2', { meanTask: null }),
			row('top-b', { meanTask: 0.7 })
		];
		expect(rankByScore(rows, 'meanTask').map((r) => [r.model.name, r.rank])).toEqual([
			['top-a', 1],
			['top-b', 1],
			['mid', 3],
			['none-1', 4],
			['none-2', 5]
		]);
	});

	it('reads Borda points and BT ratings', () => {
		const r = row('a', { bordaPoints: 12, btScore: 1010 });
		expect(scoreOf(r, 'borda')).toBe(12);
		expect(scoreOf(r, 'btScore')).toBe(1010);
	});
});

describe('partial evaluation', () => {
	it('hides BT for rows missing a benchmark task and Borda for rows missing a visible task', () => {
		const r = row('p', {
			bordaPoints: 12,
			btScore: 700,
			coverage: { benchmark: false, visible: true }
		});
		expect(scoreOf(r, 'btScore')).toBeNull();
		expect(isPartial(r, 'btScore')).toBe(true);
		expect(scoreOf(r, 'borda')).toBe(12);
		expect(isPartial(r, 'borda')).toBe(false);
		const narrowed = { ...r, coverage: { benchmark: false, visible: false } };
		expect(scoreOf(narrowed, 'borda')).toBeNull();
		// No coverage info (not passed through applyFilters): shown as-is.
		expect(scoreOf(row('q', { btScore: 900 }), 'btScore')).toBe(900);
	});

	it('still ranks partial rows by their raw value', () => {
		const rows = [
			row('full', { btScore: 1000, coverage: { benchmark: true, visible: true } }),
			row('partial', { btScore: 1100, coverage: { benchmark: false, visible: false } })
		];
		expect(rankByScore(rows, 'btScore').map((r) => [r.model.name, r.rank])).toEqual([
			['partial', 1],
			['full', 2]
		]);
	});
});

describe('unscoredLast', () => {
	const full = { coverage: { benchmark: true, visible: true } };
	const partial = { coverage: { benchmark: false, visible: false } };
	const names = (rows: SummaryRow[]) => rows.map((r) => [r.model.name, r.rank]);

	it('moves partial rows below every scored row, keeping their order', () => {
		const rows = rankByScore(
			[
				row('full-low', { btScore: 900, ...full }),
				row('partial-high', { btScore: 1100, ...partial }),
				row('full-high', { btScore: 1000, ...full }),
				row('partial-low', { btScore: 800, ...partial })
			],
			'btScore'
		);
		expect(names(unscoredLast(rows, 'btScore'))).toEqual([
			['full-high', 1],
			['full-low', 2],
			['partial-high', 3],
			['partial-low', 4]
		]);
	});

	it('works on the incoming (Borda) order and keeps ties', () => {
		const rows = [
			row('a', { bordaPoints: 9, ...full }, 1),
			row('p', { bordaPoints: 8, ...partial }, 2),
			row('b', { bordaPoints: 7, ...full }, 3),
			row('c', { bordaPoints: 7, ...full }, 3)
		];
		expect(names(unscoredLast(rows, 'borda'))).toEqual([
			['a', 1],
			['b', 2],
			['c', 2],
			['p', 4]
		]);
	});

	it('returns the rows unchanged when every row has a score', () => {
		const rows = [row('a', { btScore: 1, ...full }, 1), row('b', { btScore: 0, ...full }, 2)];
		expect(unscoredLast(rows, 'btScore')).toEqual(rows);
	});
});

describe('fmtScore', () => {
	it('shows means as percent and BT / Borda as whole numbers', () => {
		expect(fmtScore(0.7512, 'meanTask')).toBe('75.12');
		expect(fmtScore(1234.6, 'btScore')).toBe('1,235');
		expect(fmtScore(10.5, 'borda')).toBe('11');
		expect(fmtScore(null, 'borda')).toBe('—');
	});
});

describe('rankRanges', () => {
	const elo = (name: string, score: number, low: number, high: number, rank: number) =>
		row(name, { btScore: score, btScoreLow: low, btScoreHigh: high }, rank);

	it('gives each Elo row the ranks its interval allows', () => {
		const rows = [
			elo('a', 1650, 1600, 1700, 1),
			elo('b', 1600, 1550, 1650, 2),
			elo('c', 1350, 1300, 1400, 3)
		];
		const out = rankRanges(rows, 'btScore');
		// a and b overlap: either could be first; c is clearly third.
		expect(out.map((r) => r.rankRange)).toEqual([[1, 2], [1, 2], undefined]);
	});

	it('leaves other scores and unscored rows without a range', () => {
		const rows = [elo('a', 1650, 1600, 1700, 1), row('x', {}, 2)];
		expect(rankRanges(rows, 'meanTask').every((r) => r.rankRange === undefined)).toBe(true);
		expect(rankRanges(rows, 'btScore')[1].rankRange).toBeUndefined();
	});
});

describe('rankRanges', () => {
	const elo = (name: string, score: number, low: number, high: number, rank: number) =>
		row(name, { btScore: score, btScoreLow: low, btScoreHigh: high }, rank);

	it('gives each Elo row the ranks its interval allows', () => {
		const rows = [
			elo('a', 1650, 1600, 1700, 1),
			elo('b', 1600, 1550, 1650, 2),
			elo('c', 1350, 1300, 1400, 3)
		];
		// a and b overlap, so either could be first; c is clearly third.
		expect(rankRanges(rows, 'btScore').map((r) => r.rankRange)).toEqual([
			[1, 2],
			[1, 2],
			undefined
		]);
	});

	it('leaves other scores and unscored rows without a range', () => {
		const rows = [elo('a', 1650, 1600, 1700, 1), row('x', {}, 2)];
		expect(rankRanges(rows, 'meanTask').every((r) => r.rankRange === undefined)).toBe(true);
		expect(rankRanges(rows, 'btScore')[1].rankRange).toBeUndefined();
	});
});
