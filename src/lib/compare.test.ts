import { describe, expect, it } from 'vitest';
import type { Benchmark, BenchmarkSummary, SummaryRow, TaskMeta, TaskScores } from '$lib/types';
import {
	benchCell,
	benchmarkMetric,
	contextCurves,
	DEFAULT_BENCHMARKS,
	groupBenchmarks,
	hasHeldOutSplit,
	heldOutFit,
	heldOutResidual,
	publicPrivateMeans,
	languageExtremes,
	modalityList,
	sectionOf,
	supportsBenchmark,
	wellCoveredLanguages
} from '$lib/compare';

function row(name: string, over: Partial<SummaryRow> = {}): SummaryRow {
	return {
		rank: 1,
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
		scoresByTask: { a: 0.5, b: 0.5 },
		scoresByTaskType: {},
		...over
	};
}
function summary(rows: SummaryRow[], languages: string[][] = []): BenchmarkSummary {
	return {
		benchmarkName: 'B',
		taskTypes: ['Retrieval'],
		tasks: ['a', 'b'],
		tasksMeta: languages.map((ls, i) => ({
			name: `t${i}`,
			type: 'Retrieval',
			simplifiedType: 'retrieval',
			languages: ls,
			domains: [],
			modalities: ['text'],
			description: ''
		})),
		rows,
		aggregations: [],
		customGroupings: []
	} as BenchmarkSummary;
}

describe('groupBenchmarks', () => {
	const mods: Record<string, string[]> = { BEIR: ['text'], 'MIEB(eng)': ['image'] };
	const of = (n: string) => mods[n];
	const names = ['BEIR', 'MIEB(eng)', 'MTEB(Law, v1)', 'BRIGHT', 'MTEB(eng, v2)'];
	it('splits defaults by their group and extras by modality', () => {
		const modality = groupBenchmarks(names, 'modality', of);
		const domain = groupBenchmarks(names, 'domain', of);
		expect(modality.map((g) => [g.title, g.benchmarks])).toEqual([
			['Text', ['MTEB(eng, v2)']],
			['Other benchmarks', ['MIEB(eng)']]
		]);
		expect(domain.map((g) => [g.title, g.benchmarks])).toEqual([
			['Law', ['MTEB(Law, v1)']],
			['Reasoning', ['BRIGHT']],
			['Other benchmarks', ['BEIR']]
		]);
	});
	it('covers every default benchmark exactly once across the two sections', () => {
		const all = [
			...groupBenchmarks(DEFAULT_BENCHMARKS, 'modality'),
			...groupBenchmarks(DEFAULT_BENCHMARKS, 'domain')
		].flatMap((g) => g.benchmarks);
		expect(all.sort()).toEqual([...DEFAULT_BENCHMARKS].sort());
	});
	it('places unknown benchmarks by modality', () => {
		expect(sectionOf('X', ['text', 'audio'])).toBe('modality');
		expect(sectionOf('X')).toBe('domain');
	});
});

describe('supportsBenchmark', () => {
	const b = { modalities: ['text', 'image'] } as Benchmark;
	it('needs every modality of the benchmark', () => {
		expect(supportsBenchmark({ modalities: ['text'] }, b)).toBe(false);
		expect(supportsBenchmark({ modalities: ['image', 'text', 'audio'] }, b)).toBe(true);
	});
	it('treats a missing modality list as text-only', () => {
		expect(supportsBenchmark({}, { modalities: ['text'] } as Benchmark)).toBe(true);
	});
});

describe('benchCell', () => {
	const full = (name: string, bt: number) =>
		row(name, { btScore: bt, btScoreLow: bt - 10, btScoreHigh: bt + 10 });
	it('ranks by BT among complete rows only', () => {
		const partial = row('p', { btScore: 2000, scoresByTask: { a: 0.9 } });
		const s = summary([full('x', 1100), full('y', 1200), partial]);
		expect(benchCell(s, s.rows[0], true)).toEqual({
			kind: 'score',
			bt: 1100,
			lo: 1090,
			hi: 1110,
			rank: 2,
			total: 2,
			zeroShot: 100
		});
		expect(benchCell(s, partial, true)).toEqual({
			kind: 'partial',
			scored: 1,
			total: 2,
			zeroShot: 100
		});
	});
	it('separates unsupported from not evaluated', () => {
		const s = summary([]);
		expect(benchCell(s, undefined, false).kind).toBe('unsupported');
		expect(benchCell(s, undefined, true).kind).toBe('missing');
	});
});

describe('languageExtremes', () => {
	// Language "hard" is hard for everyone: the model's low absolute score
	// there is still the best of the field, so it's a relative strength.
	const field = [
		{ easy: 0.9, hard: 0.2, mid: 0.6, other: 0.5 },
		{ easy: 0.8, hard: 0.1, mid: 0.5, other: 0.6 },
		{ easy: 0.7, hard: 0.15, mid: 0.4, other: 0.7 }
	];
	const model = { easy: 0.75, hard: 0.3, mid: 0.55, other: 0.4 };
	it('ranks languages against the field, not by raw score', () => {
		const x = languageExtremes(model, [...field, model], ['easy', 'hard', 'mid', 'other'], 2);
		expect(x.strongest.map((s) => s.language)).toEqual(['hard', 'mid']);
		expect(x.weakest.map((s) => s.language)).toEqual(['other', 'easy']);
		expect(x.strongest[0]).toMatchObject({ rank: 1, total: 4 });
		expect(x.strongest[0].vsMedian).toBeCloseTo(0.3 - 0.175);
	});
	it('never lists a language as both strongest and weakest', () => {
		const x = languageExtremes(model, [...field, model], ['easy', 'hard', 'mid'], 5);
		expect(x.strongest.length + x.weakest.length).toBeLessThanOrEqual(3);
	});
});

describe('wellCoveredLanguages', () => {
	it('keeps languages seen in at least minTasks tasks', () => {
		const s = summary([], [['en', 'fr'], ['en'], ['en', 'de'], ['fr']]);
		expect(wellCoveredLanguages(s, 2).sort()).toEqual(['en', 'fr']);
	});
});

describe('heldOutFit', () => {
	// Tasks a, b public; p private. public = (a + b) / 2, held-out = p.
	const split = (rows: SummaryRow[]) => {
		const s = summary(rows);
		s.tasks = ['a', 'b', 'p'];
		s.tasksMeta = ['a', 'b', 'p'].map((name) => ({
			name,
			type: 'Retrieval',
			simplifiedType: 'retrieval',
			languages: [],
			domains: [],
			modalities: ['text'],
			description: '',
			isPublic: name !== 'p'
		}));
		return s;
	};
	const at = (name: string, held: number, pub: number, over: Partial<SummaryRow> = {}) =>
		row(name, { scoresByTask: { a: pub / 100, b: pub / 100, p: held / 100 }, ...over });
	const field = [10, 20, 30, 40, 50].map((x, i) => at(`m${i}`, x, 5 + 1.1 * x));
	it('fits public on held-out over complete base runs', () => {
		const variant = at('m0', 90, 10, { experiments: { k: 1 } });
		const partial = row('x', { scoresByTask: { a: 0.5, p: 0.5 } });
		const fit = heldOutFit(split([...field, variant, partial]))!;
		expect(fit.points).toHaveLength(5);
		expect(fit.slope).toBeCloseTo(1.1);
		expect(fit.intercept).toBeCloseTo(5);
		expect(fit.residualSd).toBeCloseTo(0);
		// Above the line = higher on public than its held-out score predicts.
		expect(heldOutResidual(fit, { heldOut: 30, public: 40 })).toBeCloseTo(2);
	});
	it('needs at least five models and both kinds of task', () => {
		expect(heldOutFit(split(field.slice(0, 4)))).toBeNull();
		expect(heldOutFit(summary(field))).toBeNull();
		const m = publicPrivateMeans(field[0], split(field))!;
		expect(m.public).toBeCloseTo(16);
		expect(m.heldOut).toBeCloseTo(10);
	});
	it('knows which benchmarks have a held-out split', () => {
		const priv = new Set(['p']);
		expect(hasHeldOutSplit({ tasks: ['a', 'p'] } as Benchmark, priv)).toBe(true);
		expect(hasHeldOutSplit({ tasks: ['p'] } as Benchmark, priv)).toBe(false);
		expect(hasHeldOutSplit({ tasks: ['a'] } as Benchmark, priv)).toBe(false);
	});
});

describe('modalityList', () => {
	it('pluralises images and joins alternatives with "or"', () => {
		expect(modalityList(['image'])).toBe('images');
		expect(modalityList(['audio', 'video'])).toBe('audio or video');
		expect(modalityList(['text', 'image', 'audio'])).toBe('text, images or audio');
		expect(modalityList([])).toBe('');
	});
});

describe('contextCurves', () => {
	const task = (scores: Record<string, Record<string, number>>) =>
		({
			splits: ['test_512', 'test_256', 'test_1024', 'dev'],
			rows: Object.entries(scores).map(([name, s]) => ({
				model: row(name).model,
				experiments: null,
				subsetScores: { default: s }
			}))
		}) as unknown as TaskScores;
	it('averages the tasks per length, in length order', () => {
		const a = task({ m: { test_256: 0.8, test_512: 0.6, test_1024: 0.4 } });
		const b = task({ m: { test_256: 1, test_512: 0.8 } });
		const { lengths, curves } = contextCurves([a, b], ['m', 'absent']);
		expect(lengths).toEqual([256, 512, 1024]);
		expect(curves[0]![0]).toBeCloseTo(90);
		expect(curves[0]![1]).toBeCloseTo(70);
		expect(curves[0]![2]).toBeNull(); // missing in one task
		expect(curves[1]).toBeNull();
	});
});

describe('benchmarkMetric', () => {
	const meta = (keys: (string | null)[]) => ({
		tasksMeta: keys.map((mainScore, i) => ({ name: `t${i}`, mainScore }) as TaskMeta)
	});
	it("names the tasks' shared main score, else says it's a mean", () => {
		expect(benchmarkMetric(meta(['ndcg_at_10', 'ndcg_at_10']))).toBe('nDCG@10');
		expect(benchmarkMetric(meta(['ndcg_at_10', 'accuracy']))).toBe('Mean of main scores');
	});
});
