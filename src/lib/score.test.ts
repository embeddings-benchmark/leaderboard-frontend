import { describe, expect, it } from 'vitest';
import type { BenchmarkSummary, ModelMeta, SummaryRow } from '$lib/types';
import {
	availableScores,
	effectiveScore,
	fmtScore,
	isPartial,
	rankByScore,
	scoreOf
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

describe('fmtScore', () => {
	it('shows means as percent and BT / Borda as whole numbers', () => {
		expect(fmtScore(0.7512, 'meanTask')).toBe('75.12');
		expect(fmtScore(1234.6, 'btScore')).toBe('1,235');
		expect(fmtScore(10.5, 'borda')).toBe('11');
		expect(fmtScore(null, 'borda')).toBe('—');
	});
});
