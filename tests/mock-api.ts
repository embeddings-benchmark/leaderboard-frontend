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

// Cache summaries so repeated /scores calls don't redo the deterministic
// row generation. Build prerender alone hits each one many times.
const summaryCache = new Map<string, ReturnType<typeof buildMockSummary>>();
function getSummary(name: string) {
	let s = summaryCache.get(name);
	if (!s) {
		s = buildMockSummary(name);
		summaryCache.set(name, s);
	}
	return s;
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
	}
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
		if (sub === 'per-language') return json(res, { benchmarkName: canonicalName, rows: [] });
	}

	if (path.startsWith('/v1/tasks/')) {
		const sub = path.slice('/v1/tasks/'.length);
		if (sub.endsWith('/scores')) {
			const name = decodeURIComponent(sub.slice(0, -'/scores'.length));
			const task = MOCK_TASKS.find((t) => t.name === name) ?? MOCK_TASKS[0];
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
