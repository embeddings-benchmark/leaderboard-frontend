import { describe, expect, it } from 'vitest';
import type { BenchmarkSummary, ModelMeta, SummaryRow, TaskMeta } from '$lib/types';
import {
	markTies,
	type ScatterPoint,
	type ScatterSpec,
	performanceOverTimePlot,
	performanceSizePlot,
	sizeFrontierRows
} from './figures';

function model(name: string, overrides: Partial<ModelMeta> = {}): ModelMeta {
	return {
		name,
		displayName: name,
		org: '',
		zeroShotPct: 100,
		activeParamsB: 1,
		totalParamsB: 1,
		embeddingDim: 768,
		maxTokens: 512,
		modelType: 'dense',
		instructionTuned: false,
		openWeights: true,
		sentenceTransformersCompatible: true,
		releaseDate: '2024-01-01',
		...overrides
	};
}

function row(rank: number, m: ModelMeta, mean: number | null, byType = {}): SummaryRow {
	return {
		rank,
		model: m,
		zeroShotPct: m.zeroShotPct,
		activeParamsB: m.activeParamsB,
		totalParamsB: m.totalParamsB,
		embeddingDim: m.embeddingDim,
		maxTokens: m.maxTokens,
		meanTask: mean,
		meanTaskType: mean,
		scoresByTask: {},
		scoresByTaskType: byType
	};
}

function task(name: string, type: string): TaskMeta {
	return {
		name,
		type,
		simplifiedType: type.toLowerCase(),
		languages: ['eng-Latn'],
		domains: ['general'],
		modalities: ['text'],
		description: ''
	};
}

function summary(rows: SummaryRow[], taskTypes: string[] = []): BenchmarkSummary {
	return {
		benchmarkName: 'TestBench',
		taskTypes,
		tasks: [],
		tasksMeta: taskTypes.map((t, i) => task(`T${i}`, t)),
		rows,
		aggregations: ['mean_task']
	};
}

const pointsById = (spec: ScatterSpec) => new Map(spec.points.map((p) => [p.id, p]));
const detail = (spec: ScatterSpec, id: string, key: string) =>
	pointsById(spec)
		.get(id)!
		.details.find(([k]) => k === key)?.[1];

describe('performanceSizePlot', () => {
	it('drops rows with null active params or null score', () => {
		const a = row(1, model('a', { activeParamsB: 1 }), 0.7);
		const b = row(2, model('b', { activeParamsB: null }), 0.5); // dropped: unknown params
		const c = row(3, model('c', { activeParamsB: 2 }), null); // dropped: null mean
		const pts = pointsById(performanceSizePlot(summary([a, b, c])));
		expect([...pts.keys()]).toEqual(['a']);
		expect(pts.get('a')).toMatchObject({ x: 1e9, y: 70 });
	});

	it('clamps 0 active params to 1 instead of dropping the row', () => {
		// Static/model2vec models are entirely a lookup table, so their
		// active-parameter count (n_parameters - n_embedding_parameters) is
		// legitimately 0 — a log-scale axis can't place a point at 0, so we
		// clamp to 1 rather than dropping the model from the chart (#5079).
		const a = row(1, model('a', { activeParamsB: 0 }), 0.6);
		const pts = pointsById(performanceSizePlot(summary([a])));
		expect(pts.get('a')).toMatchObject({ x: 1, y: 60 });
	});

	it('keeps models without an embedding dim on the chart', () => {
		// Rerankers (no embedding dim) once vanished from the chart (mteb#5686).
		const dense = row(1, model('dense', { embeddingDim: 1024 }), 0.7);
		const reranker = row(2, model('reranker', { embeddingDim: null }), 0.6);
		const spec = performanceSizePlot(summary([dense, reranker]));
		const pts = pointsById(spec);
		expect(pts.has('dense')).toBe(true);
		expect(pts.has('reranker')).toBe(true);
		expect(detail(spec, 'reranker', 'Embedding dim')).toBe('—');
	});

	it('includes score, active and total parameters (known or not) and rank in the tooltip', () => {
		const known = row(1, model('known', { totalParamsB: 1.5 }), 0.7);
		const unknown = row(2, model('unknown', { totalParamsB: null }), 0.6);
		const spec = performanceSizePlot(summary([known, unknown]));
		expect(detail(spec, 'known', 'Mean (Task)')).toBe('70.00');
		expect(detail(spec, 'known', 'Active parameters')).toBe('1.0 B');
		expect(detail(spec, 'known', 'Total parameters')).toBe('1.5 B');
		expect(detail(spec, 'unknown', 'Total parameters')).toBe('—');
		expect(detail(spec, 'unknown', 'Rank')).toBe('2');
	});

	it('flags pinned rows', () => {
		const a = row(1, model('a', { activeParamsB: 1 }), 0.7);
		const b = row(2, model('b', { activeParamsB: 1 }), 0.6);
		const pts = pointsById(performanceSizePlot(summary([a, b]), new Set(['b'])));
		expect(pts.get('a')!.pinned).toBe(false);
		expect(pts.get('b')!.pinned).toBe(true);
	});

	it('marks frontier models; the rest are drawn muted', () => {
		const big = row(1, model('big', { activeParamsB: 7 }), 0.7);
		const small = row(2, model('small', { activeParamsB: 0.1 }), 0.5);
		const off = row(3, model('off', { activeParamsB: 1 }), 0.4);
		const pts = pointsById(performanceSizePlot(summary([big, small, off])));
		expect(pts.get('big')!.frontier).toBe(true);
		expect(pts.get('small')!.frontier).toBe(true);
		expect(pts.get('off')!.frontier).toBe(false);
	});

	it('draws the Pareto frontier sorted by size', () => {
		const big = row(1, model('big', { activeParamsB: 7 }), 0.7);
		const small = row(2, model('small', { activeParamsB: 0.1 }), 0.5);
		const off = row(3, model('off', { activeParamsB: 1 }), 0.4);
		const spec = performanceSizePlot(summary([big, small, off]));
		expect(spec.frontier).toEqual([
			[0.1e9, 50],
			[7e9, 70]
		]);
	});

	it('follows the picked score and size axis', () => {
		// Active: A (1B) is smallest and best on BT. Total: B (2B) beats A (8B).
		const a = {
			...row(1, model('a', { activeParamsB: 1, totalParamsB: 8 }), 0.5),
			btScore: 1100
		};
		const b = {
			...row(2, model('b', { activeParamsB: 2, totalParamsB: 2 }), 0.6),
			btScore: 1050
		};
		const active = performanceSizePlot(summary([a, b]), new Set(), 'btScore', 'active');
		expect(active.frontier).toEqual([[1e9, 1100]]);
		expect(active.y.title).toBe('Elo');
		expect(active.x).toMatchObject({
			title: 'Active parameters',
			subtitle: '~Runtime (log scale)'
		});
		const total = performanceSizePlot(summary([a, b]), new Set(), 'btScore', 'total');
		expect(total.frontier).toEqual([
			[2e9, 1050],
			[8e9, 1100]
		]);
		expect(total.x).toMatchObject({ title: 'Total parameters', subtitle: '~Memory (log scale)' });
		expect(sizeFrontierRows(summary([a, b]), 'btScore', 'total').map((r) => r.model.name)).toEqual([
			'b',
			'a'
		]);
	});

	it('tags each point with its rowId so a side panel can find it', () => {
		const base = row(1, model('org/m'), 0.5);
		const variant = { ...row(2, model('org/m'), 0.6), experiments: { colbert: true } };
		const pts = pointsById(performanceSizePlot(summary([base, variant])));
		expect([...pts.keys()].sort()).toEqual(['org/m', 'org/m::colbert_true']);
		expect(pts.get('org/m::colbert_true')!.variant).not.toBe('');
	});

	it('emits an empty frontier when no row can be placed', () => {
		const spec = performanceSizePlot(summary([row(1, model('a', { activeParamsB: null }), 0.5)]));
		expect(spec.points).toEqual([]);
		expect(spec.frontier).toEqual([]);
	});

	it('marks the best proprietary model with a reference line, even without a size', () => {
		const open = row(1, model('open'), 0.8);
		// Closed models usually publish no param count — they still set the line.
		const best = row(2, model('closed-best', { openWeights: false, activeParamsB: null }), 0.75);
		const worse = row(3, model('closed-worse', { openWeights: false }), 0.6);
		const unscored = row(4, model('closed-partial', { openWeights: false }), null);
		const spec = performanceSizePlot(summary([open, best, worse, unscored]));
		expect(spec.reference).toEqual({ y: 75, label: 'Best proprietary: closed-best (75.00)' });
	});

	it('omits the proprietary line when every model is open', () => {
		const spec = performanceSizePlot(summary([row(1, model('open'), 0.8)]));
		expect(spec.reference).toBeNull();
	});

	it('uses a log-scale x-axis', () => {
		// Spans many orders of magnitude across small SBERT vs 70B LLMs.
		expect(performanceSizePlot(summary([row(1, model('a'), 0.5)])).x.kind).toBe('log');
	});
});

describe('performanceOverTimePlot', () => {
	it('uses a time x-axis', () => {
		const a = row(1, model('a', { releaseDate: '2024-01-01' }), 0.6);
		expect(performanceOverTimePlot(summary([a])).x.kind).toBe('time');
	});

	it('marks record setters as the frontier', () => {
		const late = row(1, model('late', { releaseDate: '2025-01-01' }), 0.5);
		const early = row(2, model('early', { releaseDate: '2024-01-01' }), 0.6);
		const pts = pointsById(performanceOverTimePlot(summary([late, early])));
		expect([...pts.keys()].sort()).toEqual(['early', 'late']);
		// `late` scores lower than `early`, so it's muted; `early` set a record.
		expect(pts.get('early')!.frontier).toBe(true);
		expect(pts.get('late')!.frontier).toBe(false);
	});

	it('drops rows missing a release date or score before plotting', () => {
		const dated = row(1, model('a', { releaseDate: '2024-01-01' }), 0.6);
		const undated = row(2, model('b', { releaseDate: undefined }), 0.7);
		const nullMean = row(3, model('c', { releaseDate: '2025-01-01' }), null);
		const spec = performanceOverTimePlot(summary([dated, undated, nullMean]));
		const pts = pointsById(spec);
		expect([...pts.keys()]).toEqual(['a']);
		expect(pts.get('a')).toMatchObject({ x: Date.UTC(2024, 0, 1), y: 60 });
		expect(detail(spec, 'a', 'Released')).toBe('2024-01-01');
	});

	it('steps through each new best and holds it to the latest release', () => {
		// Out of order on purpose; frontier follows release order and never regresses.
		const a = row(1, model('a', { releaseDate: '2025-06-15' }), 0.85);
		const b = row(2, model('b', { releaseDate: '2024-01-01' }), 0.6);
		const c = row(3, model('c', { releaseDate: '2024-12-01' }), 0.7);
		const d = row(4, model('d', { releaseDate: '2026-03-01' }), 0.55); // weaker, after peak
		const spec = performanceOverTimePlot(summary([a, b, c, d]));
		expect(spec.frontier.map(([, y]) => y)).toEqual([60, 70, 85, 85]);
		expect(spec.frontier[3][0]).toBe(Date.UTC(2026, 2, 1));
	});

	it('plots the picked score', () => {
		const a = { ...row(1, model('a', { releaseDate: '2024-01-01' }), 0.6), btScore: 990 };
		const b = { ...row(2, model('b', { releaseDate: '2025-01-01' }), 0.7), btScore: 1010 };
		const spec = performanceOverTimePlot(summary([a, b]), new Set(), 'btScore');
		expect(spec.frontier.map(([, y]) => y)).toEqual([990, 1010]);
		expect(spec.y.title).toBe('Elo');
		expect(spec.y.format(1010)).toBe('1,010');
	});
});

describe('markTies', () => {
	const pt = (
		id: string,
		x: number,
		y: number,
		ci?: [number, number],
		frontier = false
	): ScatterPoint => ({
		id,
		name: id,
		label: id,
		variant: '',
		x,
		y,
		ci,
		frontier,
		pinned: false,
		details: [] as [string, string][]
	});

	it('marks off-frontier points whose interval reaches the frontier at their x', () => {
		const frontier: [number, number][] = [
			[1, 1000],
			[10, 1200]
		];
		const points = [
			pt('f1', 1, 1000, [980, 1020], true),
			pt('f2', 10, 1200, [1180, 1220], true),
			pt('tied', 5, 980, [950, 1010]), // reaches 1000 (the frontier at x=5)
			pt('below', 20, 1100, [1080, 1150]), // frontier is 1200 there
			pt('no-ci', 5, 999)
		];
		markTies(points, frontier);
		expect(points.filter((p) => p.tied).map((p) => p.id)).toEqual(['tied']);
		expect(points[2].tieY).toBe(1000);
		expect(points[2].details).toContainEqual(['Frontier', 'Tied (95% interval)']);
	});
});
