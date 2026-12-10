// Tiny mock backend for Playwright e2e — listens on $MOCK_API_PORT (8787
// by default) and serves the minimum subset of `/v1/...` endpoints needed
// by the test suite and the build's prerender `entries()` walks.
//
// Reuses the fixtures that used to live in `src/lib/data/` (recovered from
// git history at 2bd2b80^ and parked under `tests/fixtures/`) so the mock
// returns realistic shapes — MTEB(eng, v2), MTEB(Multilingual, v2.1) with
// a populated `languageView`, etc.

import { createServer } from 'node:http';
import { BENCHMARK_INDEX, BENCHMARK_MENU } from './fixtures/mockBenchmarks';
import { buildMockSummary } from './fixtures/mockSummary';
import type { TaskMeta, ModelMeta } from '../src/lib/types';

const PORT = parseInt(process.env.MOCK_API_PORT || '8787', 10);
const BENCHMARK_ALIASES: Record<string, string> = {
	'MTEB(eng)': 'MTEB(eng, v2)'
};

// Private (held-out) tasks: flagged in the catalog and in their benchmark's
// summary, so /compare's public vs. private plot has data.
const PRIVATE_TASKS = new Set(['RtebEng_6', 'RtebEng_7', 'RtebEng_8']);

// Cache summaries so repeated /scores calls don't redo the deterministic
// row generation. Build prerender alone hits each one many times.
const summaryCache = new Map<string, ReturnType<typeof buildMockSummary>>();
function getSummary(name: string) {
	let s = summaryCache.get(name);
	if (!s) {
		s = buildMockSummary(name);
		for (const t of s.tasksMeta) if (PRIVATE_TASKS.has(t.name)) t.isPublic = false;
		summaryCache.set(name, s);
	}
	return s;
}

// Deterministic 0..1 noise from a string and an index.
function noise(key: string, i: number): number {
	let h = 2166136261;
	for (const ch of `${key}#${i}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
	return ((h >>> 0) % 10_000) / 10_000;
}
const clamp01 = (v: number) => Math.max(0, Math.min(0.99, v));

// `/benchmarks/{name}/per-language`: each model's mean task score, jittered
// per language, so /compare's language standings have something to rank.
function perLanguage(name: string) {
	const s = getSummary(name);
	const languages = BENCHMARK_INDEX[name]?.languages ?? [];
	return {
		benchmarkName: name,
		rows: s.rows.map((r, i) => ({
			modelName: r.model.name,
			experiments: r.experiments ?? null,
			scoresByLanguage: Object.fromEntries(
				languages.map((l) => [l, clamp01((r.meanTask ?? 0.5) + (noise(l, i) - 0.5) * 0.3)])
			)
		}))
	};
}

// LongEmbed's needle / passkey tasks report one split per document length
// (`test_256` … `test_32768`); scores fall with length, faster past a
// model's max tokens.
const LONG_CONTEXT_LENGTHS = [256, 512, 1024, 2048, 4096, 8192, 16384, 32768];
function longContextScores(name: string) {
	const s = getSummary('MTEB(Multilingual, v2.1)');
	const splits = LONG_CONTEXT_LENGTHS.map((n) => `test_${n}`);
	return {
		task: {
			...MOCK_TASKS[0],
			name,
			mainScore: 'ndcg_at_1',
			description: `Mock ${name} for e2e.`
		},
		benchmarks: ['LongEmbed'],
		subsets: ['default'],
		splits,
		rows: s.rows.map((r, i) => {
			const max = r.model.maxTokens ?? 512;
			const scores = Object.fromEntries(
				LONG_CONTEXT_LENGTHS.map((n, k) => {
					const base = (r.meanTask ?? 0.5) + 0.3 - k * 0.04;
					const past = n > max ? Math.log2(n / max) * 0.18 : 0;
					return [`test_${n}`, clamp01(base - past + (noise(name, i * 10 + k) - 0.5) * 0.06)];
				})
			);
			const mean = Object.values(scores).reduce((a, b) => a + b, 0) / splits.length;
			return {
				experiments: r.experiments ?? null,
				rank: i + 1,
				model: r.model,
				score: mean,
				subsetScores: { default: scores },
				benchmarks: ['LongEmbed'],
				trainedOn: false
			};
		})
	};
}

// `/tasks/{name}/scores` for a task of a mock benchmark: its column of the
// benchmark summary.
function taskScoresFromSummary(name: string) {
	const bench = Object.values(BENCHMARK_INDEX).find((b) => b.tasks.includes(name));
	if (!bench) return null;
	const s = getSummary(bench.name);
	const task = s.tasksMeta.find((t) => t.name === name);
	if (!task) return null;
	return {
		task,
		benchmarks: [bench.name],
		subsets: ['default'],
		splits: ['test'],
		rows: s.rows
			.filter((r) => typeof r.scoresByTask[name] === 'number')
			.map((r, i) => ({
				experiments: r.experiments ?? null,
				rank: i + 1,
				model: r.model,
				score: r.scoresByTask[name],
				subsetScores: { default: { test: r.scoresByTask[name] } },
				benchmarks: [bench.name],
				trainedOn: r.trainedOnTasks?.includes(name) ?? null
			}))
	};
}

// Minimal task/model stubs — at least one entry each so SvelteKit's
// prerender `entries()` for tasks/[name] and models/[...name] produce
// something (`handleUnseenRoutes` otherwise fails the build).
const MOCK_TASKS: TaskMeta[] = [
	{
		name: 'MockTask',
		type: 'Retrieval',
		simplifiedType: 'retrieval',
		languages: ['English'],
		domains: ['General'],
		modalities: ['text'],
		description: 'Mock retrieval task for e2e'
	},
	{
		// Distinct simplifiedType so the /tasks type-filter universe isn't a singleton.
		name: 'MockClassificationTask',
		type: 'Classification',
		simplifiedType: 'classification',
		languages: ['English'],
		domains: ['General'],
		modalities: ['text'],
		description: 'Mock classification task for e2e'
	},
	{
		// Dedicated to `cards.visual.ts`: used nowhere else, so other fixture
		// changes never move its screenshot baseline.
		name: 'VisualTask',
		type: 'STS',
		simplifiedType: 'semantic-similarity',
		languages: ['English', 'Danish'],
		domains: ['Web'],
		modalities: ['text'],
		description: 'Fixed description for the task card screenshot test.',
		numModels: 12
	},
	// Private tasks of RTEB(eng, beta); the catalog is where /compare learns
	// which benchmarks have a held-out split.
	...[...PRIVATE_TASKS].map(
		(name): TaskMeta => ({
			name,
			type: 'Retrieval',
			simplifiedType: 'retrieval',
			languages: ['English'],
			domains: ['General'],
			modalities: ['text'],
			description: `Private mock task ${name}.`,
			isPublic: false
		})
	)
];
const MOCK_MODELS: ModelMeta[] = [
	{
		name: 'mock-org/mock-model',
		displayName: 'mock-model',
		org: 'mock-org',
		zeroShotPct: 100,
		activeParamsB: 0.1,
		totalParamsB: 0.1,
		embeddingDim: 384,
		maxTokens: 512,
		releaseDate: '2025-01-15',
		modelType: 'dense',
		instructionTuned: false,
		openWeights: true,
		sentenceTransformersCompatible: true,
		modalities: ['text'],
		// Multi-language universe for /models language URL-roundtrip test.
		languages: ['English', 'Spanish', 'French'],
		// Fully open — the high end of the openness column, and the only model
		// that survives every openness filter requirement at once (AND semantics).
		openness: {
			'open weights': true,
			'open license': true,
			'open training code': true,
			'open training data': true,
			paper: true,
			'model card': true
		},
		opennessScore: 6
	},
	{
		// Distinct model type so /models model-type filter has a multi-option universe.
		name: 'mock-org/mock-cross-encoder',
		displayName: 'mock-cross-encoder',
		org: 'mock-org',
		zeroShotPct: 100,
		activeParamsB: 0.05,
		totalParamsB: 0.05,
		embeddingDim: 0,
		maxTokens: 512,
		releaseDate: '2025-02-20',
		modelType: 'cross-encoder',
		instructionTuned: false,
		openWeights: false,
		sentenceTransformersCompatible: false,
		modalities: ['text'],
		languages: ['English'],
		// Partially open — gives the column a second distinct score to sort by,
		// and gets filtered out by any requirement it doesn't satisfy.
		openness: {
			'open weights': false,
			'open license': false,
			'open training code': false,
			'open training data': false,
			paper: true,
			'model card': true
		},
		opennessScore: 2
	},
	{
		// No `openness` / `opennessScore` at all — exercises the null path: the
		// column stays visible (other rows have data) but this cell renders
		// empty, and every openness requirement filters it out. Mirrors the
		// first model's type/languages so no filter universe changes.
		name: 'mock-org/mock-unknown-openness',
		displayName: 'mock-unknown-openness',
		org: 'mock-org',
		zeroShotPct: 100,
		activeParamsB: 0.2,
		totalParamsB: 0.2,
		embeddingDim: 384,
		maxTokens: 512,
		releaseDate: '2025-03-10',
		modelType: 'dense',
		instructionTuned: false,
		openWeights: true,
		sentenceTransformersCompatible: true,
		modalities: ['text'],
		languages: ['English']
	}
];

function json(res: import('node:http').ServerResponse, body: unknown, status = 200) {
	res.writeHead(status, {
		'Content-Type': 'application/json',
		'Access-Control-Allow-Origin': '*'
	});
	res.end(JSON.stringify(body));
}

createServer((req, res) => {
	const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
	const path = url.pathname;

	if (path === '/v1/benchmarks/menu') return json(res, BENCHMARK_MENU);
	if (path === '/v1/benchmarks') return json(res, Object.values(BENCHMARK_INDEX));

	if (path === '/v1/tasks') return json(res, MOCK_TASKS);
	if (path === '/v1/models') return json(res, MOCK_MODELS);

	if (path.startsWith('/v1/benchmarks/')) {
		const rest = path.slice('/v1/benchmarks/'.length);
		const slash = rest.indexOf('/');
		const encName = slash === -1 ? rest : rest.slice(0, slash);
		const sub = slash === -1 ? '' : rest.slice(slash + 1);
		const name = decodeURIComponent(encName);
		const canonicalName = BENCHMARK_ALIASES[name] ?? name;
		const bench = BENCHMARK_INDEX[canonicalName];
		if (!bench) return json(res, { error: 'not found', name }, 404);
		if (!sub) return json(res, bench);
		if (sub === 'scores') return json(res, getSummary(canonicalName));
		if (sub === 'leaders') return json(res, { benchmarkName: canonicalName, buckets: [] });
		if (sub === 'per-language') return json(res, perLanguage(canonicalName));
	}

	if (path.startsWith('/v1/tasks/')) {
		const sub = path.slice('/v1/tasks/'.length);
		if (sub.endsWith('/scores')) {
			const name = decodeURIComponent(sub.slice(0, -'/scores'.length));
			if (/^LEMB(Needle|Passkey)Retrieval$/.test(name)) return json(res, longContextScores(name));
			const fromSummary = taskScoresFromSummary(name);
			if (fromSummary) return json(res, fromSummary);
			// Unknown task: empty scores under its own name.
			const task = MOCK_TASKS.find((t) => t.name === name) ?? { ...MOCK_TASKS[0], name };
			return json(res, { task, benchmarks: [], subsets: [], rows: [] });
		}
		const task = MOCK_TASKS.find((t) => t.name === decodeURIComponent(sub)) ?? MOCK_TASKS[0];
		return json(res, task);
	}
	if (path.startsWith('/v1/models/')) {
		const sub = path.slice('/v1/models/'.length);
		if (sub.endsWith('/scores')) {
			const name = decodeURIComponent(sub.slice(0, -'/scores'.length));
			const model = MOCK_MODELS.find((m) => m.name === name) ?? MOCK_MODELS[0];
			return json(res, { model, taskTypes: [], rows: [] });
		}
		const model = MOCK_MODELS.find((m) => m.name === decodeURIComponent(sub)) ?? MOCK_MODELS[0];
		return json(res, model);
	}

	json(res, { error: 'not found', path }, 404);
}).listen(PORT, () => {
	console.log(`mock API listening on http://localhost:${PORT}`);
});
