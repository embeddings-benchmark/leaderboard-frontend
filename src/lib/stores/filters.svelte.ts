import { untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';

import type { BenchmarkSummary, CustomGrouping, ModelType, SummaryRow, TaskMeta } from '$lib/types';
import { modelSearchKey, rowId } from '$lib/format';
import { opennessMeets, OPENNESS_FILTERABLE } from '$lib/openness';
import { paretoFrontier, paretoRanges } from '$lib/pareto';
import {
	bordaCount,
	lenientMean,
	rankedTasks,
	rankRows,
	renumber,
	strictMean,
	taskTypesFor,
	zeroShotPct
} from '$lib/ranking';
import { rankByScore, rankRanges, scoreFn, unscoredLast, type ScoreKey } from '$lib/score';
import { readParams, updateUrl } from '$lib/url-state';
import { createFacetFilter, type FacetFilter } from '$lib/stores/facet-filter.svelte';

export type ZeroShotMode = 'allow_all' | 'remove_unknown' | 'only_zero_shot';
export type InstructionMode = 'both' | 'only_instruction' | 'only_non_instruction';

// Model-size slider works in log10 of millions of params: 0 → 1M, 6 → 1T.
export const SIZE_LOG_MIN = 0;
export const SIZE_LOG_MAX = 6;
export const SIZE_MIN_M = 1; // 1M
export const SIZE_MAX_M = 1_000_000; // 1T in millions

export const MODEL_TYPES: ModelType[] = [
	'dense',
	'cross-encoder',
	'late-interaction',
	'sparse',
	'router',
	'hybrid'
];

export const MODEL_MODALITIES = ['text', 'image', 'audio', 'video'] as const;
export type ModelModality = (typeof MODEL_MODALITIES)[number];

// Hot-path constant — avoids allocating a fresh `['text']` per row.
const TEXT_ONLY: readonly string[] = ['text'];

interface FiltersState {
	// model-row filters (scalars)
	nameQuery: string;
	minModelSizeM: number;
	maxModelSizeM: number;
	// Inactive until the user moves the slider; once on, also drops unsized models.
	sizeActive: boolean;
	// Same, over active parameters (excludes embedding / inactive expert weights).
	minActiveM: number;
	maxActiveM: number;
	activeSizeActive: boolean;
	zeroShot: ZeroShotMode;
	instructions: InstructionMode;
	sentenceTransformersOnly: boolean;
	// Drops rows for experiment/ablation variants (`SummaryRow.experiments`
	// set) — keeps only each model's canonical base-run row.
	excludeExperiments: boolean;
	// Slider bounds; fall back to global defaults when no benchmark is loaded.
	availableMinModelSizeM: number;
	availableMaxModelSizeM: number;
	availableMinActiveM: number;
	availableMaxActiveM: number;
}

/** Whether a parameter count (billions) falls in [minM, maxM] millions; unsized never does. */
export function inParamRange(paramsB: number | null | undefined, minM: number, maxM: number) {
	if (paramsB == null || paramsB <= 0) return false;
	const m = paramsB * 1000;
	return m >= minM && m <= maxM;
}

/** Slider bounds: the observed min/max (millions) of a parameter count, or the global window. */
function paramBounds(values: (number | null | undefined)[]): [number, number] {
	let lowM = Number.POSITIVE_INFINITY;
	let highM = 0;
	for (const b of values) {
		if (!b) continue;
		const m = b * 1000;
		if (m < lowM) lowM = m;
		if (m > highM) highM = m;
	}
	if (highM <= 0) return [SIZE_MIN_M, SIZE_MAX_M];
	return [Math.max(SIZE_MIN_M, lowM), Math.min(SIZE_MAX_M, highM)];
}

function defaultState(): FiltersState {
	return {
		nameQuery: '',
		minModelSizeM: SIZE_MIN_M,
		maxModelSizeM: SIZE_MAX_M,
		sizeActive: false,
		minActiveM: SIZE_MIN_M,
		maxActiveM: SIZE_MAX_M,
		activeSizeActive: false,
		zeroShot: 'allow_all',
		instructions: 'both',
		sentenceTransformersOnly: false,
		excludeExperiments: false,
		availableMinModelSizeM: SIZE_MIN_M,
		availableMaxModelSizeM: SIZE_MAX_M,
		availableMinActiveM: SIZE_MIN_M,
		availableMaxActiveM: SIZE_MAX_M
	};
}

function createFilters() {
	const state = $state<FiltersState>(defaultState());
	// $state.raw because these are reassigned wholesale (never deep-mutated)
	// and contain hundreds of entries per Multilingual benchmark.
	let availableTaskTypes = $state.raw<string[]>([]);
	let availableDomains = $state.raw<string[]>([]);
	let availableModalities = $state.raw<string[]>([]);
	let availableLanguages = $state.raw<string[]>([]);
	let availableTasks = $state.raw<TaskMeta[]>([]);
	// Same-benchmark refetches (e.g. language-scoped) refresh available-* without
	// resetting user picks — otherwise toggling a language would loop.
	let lastBenchmarkName: string | null = null;

	// One FacetFilter per set-based facet. Universe accessors close over the
	// `available*` state above, so each facet stays consistent with the
	// currently loaded benchmark.
	const taskTypesFacet = createFacetFilter({
		urlParam: 'types',
		chipLabel: 'Task type',
		universe: () => availableTaskTypes
	});
	const domainsFacet = createFacetFilter({
		urlParam: 'doms',
		chipLabel: 'Domain',
		universe: () => availableDomains
	});
	const modalitiesFacet = createFacetFilter({
		urlParam: 'mods',
		chipLabel: 'Modality',
		universe: () => availableModalities
	});
	const languagesFacet = createFacetFilter({
		urlParam: 'langs',
		chipLabel: 'Lang',
		universe: () => availableLanguages
	});
	const tasksFacet = createFacetFilter({
		urlParam: 'tasks',
		chipLabel: 'Task',
		universe: () => availableTasks.map((t) => t.name)
	});
	const modelTypesFacet = createFacetFilter({
		urlParam: 'mtypes',
		chipLabel: 'Type',
		universe: () => MODEL_TYPES
	});
	const modelModalitiesFacet = createFacetFilter({
		urlParam: 'mmods',
		chipLabel: 'Modality',
		universe: () => MODEL_MODALITIES
	});
	// Pre-seed the two fixed-universe model facets so the default state
	// (everything selected) matches the legacy behaviour.
	modelTypesFacet.reset();
	modelModalitiesFacet.reset();

	// Openness requirements: a set of dimension ids the model must ALL satisfy
	// (AND semantics). Unlike the OR-facets above, empty = no filter and there
	// is no "all selected = off" shortcut. Managed directly (not a FacetFilter)
	// because the semantics differ.
	const opennessReqs = new SvelteSet<string>();

	// `scope` = benchmark-scope facets (driven by availableX, dropped on /models).
	// `model` = model-row facets (fixed universes).
	// `all` = everything that gets URL-synced + hydrated.
	const scopeFacets = [taskTypesFacet, domainsFacet, modalitiesFacet, languagesFacet, tasksFacet];
	const modelFacets = [modelTypesFacet, modelModalitiesFacet];
	const allFacets = [...modelFacets, ...scopeFacets];

	// Map for the public `toggleInSet`/`setAll` helpers — keeps FilterContent's
	// call sites unchanged after the refactor.
	type SetKey =
		| 'taskTypes'
		| 'domains'
		| 'modalities'
		| 'languages'
		| 'tasks'
		| 'modelTypes'
		| 'modelModalities';
	const facetByKey: Record<SetKey, FacetFilter> = {
		taskTypes: taskTypesFacet,
		domains: domainsFacet,
		modalities: modalitiesFacet,
		languages: languagesFacet,
		tasks: tasksFacet,
		modelTypes: modelTypesFacet,
		modelModalities: modelModalitiesFacet
	};

	function initFor(summary: BenchmarkSummary | null) {
		if (!summary) return;
		// Whole body runs inside `untrack` so calling this from an $effect
		// (the `/benchmark/[name]` page does exactly that) doesn't subscribe
		// the caller to any state read here. The facet helpers (`prune`,
		// `reset`, `seed`) all call `opts.universe()` — which reads the
		// `available*` arrays we just wrote — so without `untrack` the
		// caller-effect would subscribe to its own writes and loop on
		// `effect_update_depth_exceeded`. Writes still notify other
		// subscribers normally; `untrack` only blocks the read-subscription
		// edge.
		untrack(() => {
			const isNewBenchmark = lastBenchmarkName !== summary.benchmarkName;
			lastBenchmarkName = summary.benchmarkName;

			// Local accumulators — never reactive.
			/* eslint-disable svelte/prefer-svelte-reactivity */
			const domains = new Set<string>();
			const modalities = new Set<string>();
			const languageCount = new Map<string, number>();
			/* eslint-enable svelte/prefer-svelte-reactivity */
			for (const t of summary.tasksMeta) {
				for (const d of t.domains ?? []) domains.add(d);
				for (const m of t.modalities ?? []) modalities.add(m);
				for (const l of t.languages ?? []) languageCount.set(l, (languageCount.get(l) ?? 0) + 1);
			}
			const sortedDomains = [...domains].sort();
			const sortedModalities = [...modalities].sort();
			const sortedLanguages = [...languageCount.entries()]
				.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
				.map(([l]) => l);

			// Bracket slider bounds to the actual observed min/max — no "nice" rounding
			// outwards, otherwise a benchmark whose largest model is 7B shows a slider
			// edge at 10B and users think there are unloaded rows past the visible top.
			const [boundLow, boundHigh] = paramBounds(summary.rows.map((r) => r.model.totalParamsB));
			const [activeLow, activeHigh] = paramBounds(summary.rows.map((r) => r.model.activeParamsB));

			availableTaskTypes = [...taskTypesFor(summary.tasksMeta)].sort();
			availableTasks = summary.tasksMeta;
			availableDomains = sortedDomains;
			availableModalities = sortedModalities;
			// Languages only refresh on benchmark change so the language-scoped
			// refetch dedupe key stays stable.
			if (isNewBenchmark) {
				availableLanguages = sortedLanguages;
			}
			state.availableMinModelSizeM = boundLow;
			state.availableMaxModelSizeM = boundHigh;
			state.availableMinActiveM = activeLow;
			state.availableMaxActiveM = activeHigh;
			// Same-benchmark refetch: keep picks, just trim ones no longer in the
			// shrunk universe (otherwise sidebar shows e.g. "9/8").
			if (!isNewBenchmark) {
				for (const f of scopeFacets) f.prune();
				sync();
				return;
			}
			// New benchmark — reset every scope facet to its (just-updated) universe.
			for (const f of scopeFacets) f.reset();
			state.minModelSizeM = boundLow;
			state.maxModelSizeM = boundHigh;
			state.sizeActive = false;
			state.minActiveM = activeLow;
			state.maxActiveM = activeHigh;
			state.activeSizeActive = false;

			// Layer URL params on top so deep links restore the exact view.
			hydrateFromUrl();
			sync();
		});
	}

	function hydrateFromUrl() {
		const p = readParams();
		const q = p.get('q');
		if (q !== null) state.nameQuery = q;
		// A bound counts only when it parses as a number; an empty or garbled
		// one (`?maxActive=`, `?minActive=abc`) is ignored, and the filter
		// turns on only if at least one bound parsed.
		const bound = (raw: string | null): number | null => {
			if (raw === null || raw.trim() === '') return null;
			const n = Number(raw);
			return Number.isFinite(n) ? n : null;
		};
		const min = bound(p.get('minSize'));
		const max = bound(p.get('maxSize'));
		if (min !== null) state.minModelSizeM = min;
		if (max !== null) state.maxModelSizeM = max;
		if (min !== null || max !== null) state.sizeActive = true;
		const minA = bound(p.get('minActive'));
		const maxA = bound(p.get('maxActive'));
		if (minA !== null) state.minActiveM = minA;
		if (maxA !== null) state.maxActiveM = maxA;
		if (minA !== null || maxA !== null) state.activeSizeActive = true;
		const inst = p.get('inst');
		if (inst === 'only_instruction' || inst === 'only_non_instruction' || inst === 'both') {
			state.instructions = inst;
		}
		const zs = p.get('zs');
		if (zs === 'allow_all' || zs === 'remove_unknown' || zs === 'only_zero_shot')
			state.zeroShot = zs;
		if (p.get('st') === '1') state.sentenceTransformersOnly = true;
		if (p.get('noexp') === '1') state.excludeExperiments = true;
		const openreq = p.get('openreq');
		if (openreq !== null) {
			opennessReqs.clear();
			const valid = new Set<string>(OPENNESS_FILTERABLE.map((d) => d.id));
			for (const id of openreq.split(',')) if (valid.has(id)) opennessReqs.add(id);
		}
		// Set facets: seed delegates to FacetFilter, which intersects URL values
		// with the current universe (silently drops unknowns from stale links).
		for (const f of allFacets) f.seed();
	}

	// Microtask-debounced URL sync. `untrack` prevents reactive subscribers
	// from binding to state reads when called from inside an $effect.
	let syncScheduled = false;
	function sync() {
		if (syncScheduled) return;
		syncScheduled = true;
		queueMicrotask(() => {
			syncScheduled = false;
			doSync();
		});
	}
	function doSync() {
		untrack(() => {
			const patch: Record<string, string | null> = {
				q: state.nameQuery || null,
				minSize: state.sizeActive ? String(state.minModelSizeM) : null,
				maxSize: state.sizeActive ? String(state.maxModelSizeM) : null,
				minActive: state.activeSizeActive ? String(state.minActiveM) : null,
				maxActive: state.activeSizeActive ? String(state.maxActiveM) : null,
				inst: state.instructions !== 'both' ? state.instructions : null,
				zs: state.zeroShot !== 'allow_all' ? state.zeroShot : null,
				st: state.sentenceTransformersOnly ? '1' : null,
				noexp: state.excludeExperiments ? '1' : null,
				// Canonical order (not insertion order) so the URL is stable.
				openreq:
					opennessReqs.size > 0
						? OPENNESS_FILTERABLE.filter((d) => opennessReqs.has(d.id))
								.map((d) => d.id)
								.join(',')
						: null
			};
			for (const f of allFacets) patch[f.urlParam] = f.urlValue();
			updateUrl(patch);
		});
	}

	function resetModelFilters() {
		state.nameQuery = '';
		state.minModelSizeM = state.availableMinModelSizeM;
		state.maxModelSizeM = state.availableMaxModelSizeM;
		state.sizeActive = false;
		state.minActiveM = state.availableMinActiveM;
		state.maxActiveM = state.availableMaxActiveM;
		state.activeSizeActive = false;
		state.zeroShot = 'allow_all';
		state.instructions = 'both';
		state.sentenceTransformersOnly = false;
		state.excludeExperiments = false;
		opennessReqs.clear();
		for (const f of modelFacets) f.reset();
		sync();
	}

	function resetCustomize() {
		for (const f of scopeFacets) f.reset();
		sync();
	}

	function toggleInSet(key: SetKey, name: string) {
		facetByKey[key].toggle(name);
		sync();
	}

	function setAll(key: SetKey, values: readonly string[], checked: boolean) {
		const f = facetByKey[key];
		f.replace(checked ? values : []);
		sync();
	}

	return {
		get nameQuery() {
			return state.nameQuery;
		},
		set nameQuery(v: string) {
			state.nameQuery = v;
			sync();
		},
		get minModelSizeM() {
			return state.minModelSizeM;
		},
		set minModelSizeM(v: number) {
			state.minModelSizeM = v;
			state.sizeActive = true;
			sync();
		},
		get maxModelSizeM() {
			return state.maxModelSizeM;
		},
		set maxModelSizeM(v: number) {
			state.maxModelSizeM = v;
			state.sizeActive = true;
			sync();
		},
		get sizeActive() {
			return state.sizeActive;
		},
		get minActiveM() {
			return state.minActiveM;
		},
		set minActiveM(v: number) {
			state.minActiveM = v;
			state.activeSizeActive = true;
			sync();
		},
		get maxActiveM() {
			return state.maxActiveM;
		},
		set maxActiveM(v: number) {
			state.maxActiveM = v;
			state.activeSizeActive = true;
			sync();
		},
		get activeSizeActive() {
			return state.activeSizeActive;
		},
		/** Turn a size range off (back to the benchmark's bounds), without touching the URL twice. */
		clearSize(kind: 'total' | 'active') {
			if (kind === 'total') {
				state.minModelSizeM = state.availableMinModelSizeM;
				state.maxModelSizeM = state.availableMaxModelSizeM;
				state.sizeActive = false;
			} else {
				state.minActiveM = state.availableMinActiveM;
				state.maxActiveM = state.availableMaxActiveM;
				state.activeSizeActive = false;
			}
			sync();
		},
		get zeroShot() {
			return state.zeroShot;
		},
		set zeroShot(v: ZeroShotMode) {
			state.zeroShot = v;
			sync();
		},
		get instructions() {
			return state.instructions;
		},
		set instructions(v: InstructionMode) {
			state.instructions = v;
			sync();
		},
		get sentenceTransformersOnly() {
			return state.sentenceTransformersOnly;
		},
		set sentenceTransformersOnly(v: boolean) {
			state.sentenceTransformersOnly = v;
			sync();
		},
		get excludeExperiments() {
			return state.excludeExperiments;
		},
		set excludeExperiments(v: boolean) {
			state.excludeExperiments = v;
			sync();
		},
		// Openness requirements (AND). Returns the live SvelteSet for identity-
		// stable subscriptions; mutate via toggleOpennessReq / setAllOpennessReqs
		// so URL sync stays automatic.
		get opennessReqs(): SvelteSet<string> {
			return opennessReqs;
		},
		toggleOpennessReq(id: string) {
			if (opennessReqs.has(id)) opennessReqs.delete(id);
			else opennessReqs.add(id);
			sync();
		},
		setAllOpennessReqs(checked: boolean) {
			opennessReqs.clear();
			if (checked) for (const d of OPENNESS_FILTERABLE) opennessReqs.add(d.id);
			sync();
		},
		// Each get returns the underlying SvelteSet — same identity-preserving
		// contract the legacy store provided, so SummaryTable / FilterFacet
		// subscribers don't re-bind on every benchmark switch.
		get modelTypes(): SvelteSet<string> {
			return modelTypesFacet.picked;
		},
		get modelModalities(): SvelteSet<string> {
			return modelModalitiesFacet.picked;
		},
		get taskTypes(): SvelteSet<string> {
			return taskTypesFacet.picked;
		},
		get domains(): SvelteSet<string> {
			return domainsFacet.picked;
		},
		get modalities(): SvelteSet<string> {
			return modalitiesFacet.picked;
		},
		get languages(): SvelteSet<string> {
			return languagesFacet.picked;
		},
		get tasks(): SvelteSet<string> {
			return tasksFacet.picked;
		},
		get availableTaskTypes() {
			return availableTaskTypes;
		},
		get availableDomains() {
			return availableDomains;
		},
		get availableModalities() {
			return availableModalities;
		},
		get availableLanguages() {
			return availableLanguages;
		},
		get availableTasks() {
			return availableTasks;
		},
		get availableMinModelSizeM() {
			return state.availableMinModelSizeM;
		},
		get availableMaxModelSizeM() {
			return state.availableMaxModelSizeM;
		},
		get availableMinActiveM() {
			return state.availableMinActiveM;
		},
		get availableMaxActiveM() {
			return state.availableMaxActiveM;
		},
		// Facet instances exposed for chip / count derivations in FilterContent
		// (read-only — mutations still flow through toggleInSet / setAll so the
		// URL sync stays automatic).
		get modelFacets(): readonly FacetFilter[] {
			return modelFacets;
		},
		get scopeFacets(): readonly FacetFilter[] {
			return scopeFacets;
		},
		initFor,
		// Public for pages without a benchmark summary (e.g. /models); /benchmark
		// calls it implicitly inside initFor.
		hydrateFromUrl,
		resetModelFilters,
		resetCustomize,
		toggleInSet,
		setAll
	};
}

export const filters = createFilters();

function isFullSet(selected: Set<string>, available: string[]): boolean {
	// "Full" = no narrowing. Empty universe = always full; empty pick set on a
	// populated universe = explicit "exclude everything".
	if (available.length === 0) return true;
	if (selected.size === 0) return false;
	// Element-wise check (not size===size): a server-scoped refetch can shrink
	// the universe while the user's pick set keeps a different element of the
	// same size.
	return available.every((x) => selected.has(x));
}

// Reverse lookup (dimension -> task name -> group label) built once from
// summary.customGroupings. Cached separately from tasksByType since it
// doesn't depend on the active filters — backs the scoresByCustomGroup
// recompute in narrowTasks/computeAgg below.
const _customGroupTaskLookupCache = new WeakMap<
	BenchmarkSummary,
	Map<string, Map<string, string>>
>();
function customGroupTaskLookup(summary: BenchmarkSummary): Map<string, Map<string, string>> {
	const cached = _customGroupTaskLookupCache.get(summary);
	if (cached) return cached;
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const byDim = new Map<string, Map<string, string>>();
	for (const dim of summary.customGroupings ?? []) {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const taskToLabel = new Map<string, string>();
		for (const g of dim.groups) {
			for (const t of g.tasks) taskToLabel.set(t, g.label);
		}
		byDim.set(dim.name, taskToLabel);
	}
	_customGroupTaskLookupCache.set(summary, byDim);
	return byDim;
}

// Cached per (summary, task-filter signature) so name-search keystrokes
// reuse the previous narrowing result.
interface NarrowingResult {
	signature: string;
	fullView: boolean;
	visibleTasks: TaskMeta[];
	taskTypesOut: string[];
	taskNamesOut: string[];
	tasksByType: Map<string, string[]>;
	// dimension -> label -> visible task names (empty in fullView, where
	// computeAgg is skipped and rows pass through unchanged).
	customGroupTasksByLabel: Map<string, Map<string, string[]>>;
	// summary.customGroupings narrowed like taskTypesOut narrows taskTypes —
	// empty groups/dimensions drop out.
	customGroupingsOut: CustomGrouping[];
	// Rows scored and ranked over the visible tasks (the API's in fullView),
	// with Borda points and coverage, before any row filter. `null` until
	// first needed.
	pointedRows: SummaryRow[] | null;
}
const _narrowingCache = new WeakMap<BenchmarkSummary, NarrowingResult>();

function narrowTasks(summary: BenchmarkSummary, lenient: boolean): NarrowingResult {
	// Signature of every input that flips `fullView` or changes
	// `visibleTasks`; sets sorted so iteration order is stable.
	const sig = [
		lenient ? 'L' : 'S',
		[...filters.taskTypes].sort().join('|'),
		[...filters.domains].sort().join('|'),
		[...filters.modalities].sort().join('|'),
		[...filters.tasks].sort().join('|'),
		filters.availableTaskTypes.length,
		filters.availableDomains.length,
		filters.availableModalities.length
	].join('§');
	const cached = _narrowingCache.get(summary);
	if (cached && cached.signature === sig) return cached;

	// Against the sidebar's own list (the tasks' types), not `summary.taskTypes`:
	// that one is the API's summary-table aggregation and can differ (empty on
	// ViDoRe v3).
	const fullTypes = isFullSet(filters.taskTypes, filters.availableTaskTypes);
	const fullDomains = isFullSet(filters.domains, filters.availableDomains);
	const fullModalities = isFullSet(filters.modalities, filters.availableModalities);
	const fullTasks = isFullSet(filters.tasks, summary.tasks);
	const fullView = fullTypes && fullDomains && fullModalities && fullTasks;

	let visibleTasks: TaskMeta[];
	let taskTypesOut: string[];
	let taskNamesOut: string[];
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const tasksByType = new Map<string, string[]>();
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const customGroupTasksByLabel = new Map<string, Map<string, string[]>>();
	let customGroupingsOut: CustomGrouping[];
	if (fullView) {
		visibleTasks = summary.tasksMeta;
		taskTypesOut = summary.taskTypes;
		taskNamesOut = summary.tasks;
		customGroupingsOut = summary.customGroupings ?? [];
	} else {
		visibleTasks = summary.tasksMeta.filter((t) => {
			if (!fullTypes && !filters.taskTypes.has(t.type)) return false;
			if (!fullDomains && !t.domains.some((d) => filters.domains.has(d))) return false;
			if (!fullModalities && !(t.modalities ?? []).some((m) => filters.modalities.has(m)))
				return false;
			if (!fullTasks && !filters.tasks.has(t.name)) return false;
			return true;
		});
		const visibleTaskNames = new Set(visibleTasks.map((t) => t.name));
		const visibleTaskTypes = taskTypesFor(visibleTasks);
		taskTypesOut = summary.taskTypes.filter((t) => visibleTaskTypes.has(t));
		taskNamesOut = summary.tasks.filter((t) => visibleTaskNames.has(t));
		// Bucket once so the per-row aggregate loop is O(rows × visibleTasks).
		// Like the backend, skip tasks without results or that don't count.
		const customGroupTaskLookupByDim = customGroupTaskLookup(summary);
		const scoredTasks = new Set(rankedTasks(summary, taskNamesOut));
		for (const t of visibleTasks) {
			if (!scoredTasks.has(t.name)) continue;
			const arr = tasksByType.get(t.type);
			if (arr) arr.push(t.name);
			else tasksByType.set(t.type, [t.name]);

			for (const [dim, taskToLabel] of customGroupTaskLookupByDim) {
				const label = taskToLabel.get(t.name);
				if (label === undefined) continue;
				let byLabel = customGroupTasksByLabel.get(dim);
				if (!byLabel) {
					// eslint-disable-next-line svelte/prefer-svelte-reactivity
					byLabel = new Map();
					customGroupTasksByLabel.set(dim, byLabel);
				}
				const labelArr = byLabel.get(label);
				if (labelArr) labelArr.push(t.name);
				else byLabel.set(label, [t.name]);
			}
		}
		customGroupingsOut = (summary.customGroupings ?? [])
			.map((dim) => ({
				...dim,
				// Scoped groups have empty `tasks` (so never get a bucket) — keep
				// them regardless instead of reading that as zero visible tasks.
				groups: dim.groups.filter(
					(g) =>
						g.tasksComplete === false ||
						(customGroupTasksByLabel.get(dim.name)?.get(g.label)?.length ?? 0) > 0
				)
			}))
			.filter((dim) => dim.groups.length > 0);
	}

	const result: NarrowingResult = {
		signature: sig,
		fullView,
		visibleTasks,
		taskTypesOut,
		taskNamesOut,
		tasksByType,
		customGroupTasksByLabel,
		customGroupingsOut,
		pointedRows: null
	};
	_narrowingCache.set(summary, result);
	return result;
}

// Recompute scores and ranks over the visible tasks.
function scoreAndRank(
	summary: BenchmarkSummary,
	narrow: NarrowingResult,
	lenient: boolean
): SummaryRow[] {
	const { taskNamesOut, taskTypesOut, tasksByType, customGroupTasksByLabel, customGroupingsOut } =
		narrow;
	const tasks = rankedTasks(summary, taskNamesOut);
	// Under a language filter the API averages the scores a model has. Ranks
	// and custom groups still need every score.
	const mean = lenient ? lenientMean : strictMean;

	return rankRows(summary, tasks).map(({ row, rank, metrics }) => {
		const meanOver = (names: readonly string[]) => mean(names.map((t) => row.scoresByTask[t]));

		const scoresByTaskType: Record<string, number> = {};
		for (const tt of taskTypesOut) {
			const typeMean = meanOver(tasksByType.get(tt) ?? []);
			if (typeMean !== null) scoresByTaskType[tt] = typeMean;
		}

		const scoresByCustomGroup: Record<string, Record<string, number>> = {};
		for (const dim of customGroupingsOut) {
			const dimOut: Record<string, number> = {};
			for (const g of dim.groups) {
				// Scoped groups can't be recomputed from whole-task scores, so they
				// keep the server's value.
				const v =
					g.tasksComplete === false
						? row.scoresByCustomGroup?.[dim.name]?.[g.label]
						: strictMean(
								(customGroupTasksByLabel.get(dim.name)?.get(g.label) ?? []).map(
									(t) => row.scoresByTask[t]
								)
							);
				if (v != null) dimOut[g.label] = v;
			}
			if (Object.keys(dimOut).length > 0) scoresByCustomGroup[dim.name] = dimOut;
		}

		return {
			...row,
			rank,
			// Older APIs don't say which tasks count or list trained-on tasks
			// without results, so keep their percentage.
			zeroShotPct: summary.rankedTasks?.length ? zeroShotPct(row, tasks) : row.zeroShotPct,
			meanTask: lenient ? meanOver(tasks) : metrics[summary.primaryMetric ?? 'mean_task'],
			meanTaskType: lenient
				? lenientMean([...tasksByType.values()].map(meanOver))
				: metrics.mean_task_type,
			scoresByTaskType,
			scoresByCustomGroup
		};
	});
}

// Attach Borda points over `tasks` and task coverage to every row.
function withPoints(
	summary: BenchmarkSummary,
	rows: readonly SummaryRow[],
	tasks: readonly string[]
): SummaryRow[] {
	const points = new Map([...bordaCount(summary, tasks)].map(([r, p]) => [rowId(r), p]));
	const hasAll = (row: SummaryRow, names: readonly string[]) =>
		names.every((t) => Number.isFinite(row.scoresByTask[t]));
	return rows.map((row) => ({
		...row,
		bordaPoints: points.get(rowId(row)) ?? 0,
		coverage: { benchmark: hasAll(row, summary.tasks), visible: hasAll(row, tasks) }
	}));
}

/**
 * The summary narrowed by the sidebar filters and name search, with Borda
 * points on every row. `scoreKey` re-ranks by that score and computes the
 * Pareto tag over it; omitted, rows keep the Borda order and the tag uses
 * Mean (Task).
 */
export function applyFilters(summary: BenchmarkSummary, scoreKey?: ScoreKey): BenchmarkSummary {
	// Empty language pick set = "exclude everything"; the backend's `?languages=`
	// treats it as no filter, so enforce the drop client-side.
	if (filters.availableLanguages.length > 0 && filters.languages.size === 0) {
		return {
			...summary,
			rows: [],
			tasks: [],
			tasksMeta: [],
			taskTypes: [],
			customGroupings: []
		};
	}
	// Language is server-scoped via `?languages=` — don't refilter client-side.
	const lenient =
		filters.languages.size > 0 && filters.languages.size < filters.availableLanguages.length;
	const narrow = narrowTasks(summary, lenient);
	const { fullView, visibleTasks, taskTypesOut, taskNamesOut, customGroupingsOut } = narrow;

	// All tasks filtered out → drop rows too; otherwise the table renders model
	// names with all-`—` aggregates.
	if (!fullView && visibleTasks.length === 0) {
		return {
			...summary,
			rows: [],
			tasks: [],
			tasksMeta: [],
			taskTypes: [],
			customGroupings: []
		};
	}

	const q = filters.nameQuery.trim().toLowerCase();
	// Re-rank 1..N when an explicit filter narrows rows; name search alone is a
	// find-in-table gesture and keeps original ranks.
	const rowFilterActive =
		filters.instructions !== 'both' ||
		filters.sentenceTransformersOnly ||
		filters.excludeExperiments ||
		filters.opennessReqs.size > 0 ||
		filters.modelTypes.size !== MODEL_TYPES.length ||
		filters.modelModalities.size !== MODEL_MODALITIES.length ||
		filters.sizeActive ||
		filters.activeSizeActive ||
		filters.zeroShot !== 'allow_all';
	const matchesQuery = (row: SummaryRow): boolean => !q || modelSearchKey(row.model).includes(q);
	// Every row filter except the name search — see `paretoModels` below.
	const passesRowFilter = (row: SummaryRow): boolean => {
		const m = row.model;
		if (filters.instructions === 'only_instruction' && !m.instructionTuned) return false;
		if (filters.instructions === 'only_non_instruction' && m.instructionTuned) return false;

		if (filters.sentenceTransformersOnly && !m.sentenceTransformersCompatible) return false;

		if (filters.excludeExperiments && row.experiments) return false;

		if (filters.opennessReqs.size > 0 && !opennessMeets(m, filters.opennessReqs)) return false;

		if (!filters.modelTypes.has(m.modelType)) return false;

		if (filters.modelModalities.size < MODEL_MODALITIES.length) {
			const mm = m.modalities ?? TEXT_ONLY;
			let any = false;
			for (const x of mm) {
				if (filters.modelModalities.has(x)) {
					any = true;
					break;
				}
			}
			if (!any) return false;
		}

		// Active size filter also drops unsized (proprietary) models.
		if (
			filters.sizeActive &&
			!inParamRange(m.totalParamsB, filters.minModelSizeM, filters.maxModelSizeM)
		)
			return false;
		if (
			filters.activeSizeActive &&
			!inParamRange(m.activeParamsB, filters.minActiveM, filters.maxActiveM)
		)
			return false;

		if (filters.zeroShot === 'only_zero_shot' && row.zeroShotPct !== 100) return false;
		if (filters.zeroShot === 'remove_unknown' && row.zeroShotPct === -1) return false;

		return true;
	};

	// Every row, scored and ranked over the visible tasks, with its Borda
	// points (the Borda Count score) and coverage, which decides whether a
	// partially evaluated row shows a BT / Borda score (see `scoreOf`).
	narrow.pointedRows ??= withPoints(
		summary,
		fullView ? summary.rows : scoreAndRank(summary, narrow, lenient),
		rankedTasks(summary, taskNamesOut)
	);
	let allRows = narrow.pointedRows;
	// The picked score re-ranks every model by it. Borda is already ranked by
	// `scoreAndRank` on a narrowed view; unfiltered rows carry the API's Borda
	// rank, which (until mteb#5712) also counts partly run tasks, so rank those
	// by the points shown instead. HUME keeps its order (shown by Mean (Subset)).
	const rerank = scoreKey && (scoreKey !== 'borda' || (fullView && !summary.subsetsByTask));
	if (rerank) allRows = rankByScore(allRows, scoreKey);
	// Models without a score for it (partial evaluations) go below every model
	// with one, whichever score is picked.
	if (scoreKey) allRows = unscoredLast(allRows, scoreKey);
	const candidates = allRows.filter(passesRowFilter);

	// Ranks compare all models, like the API's. Row filters hide models and
	// renumber the rest; name search alone keeps the original ranks.
	const renumbered = rowFilterActive ? renumber(candidates) : candidates;
	// Elo: the ranks each model's interval allows, among the models in view.
	const rankedRows = scoreKey ? rankRanges(renumbered, scoreKey) : renumbered;

	// Like rank, the frontier ignores the name search (a find-in-table
	// gesture): searching "e5" must not mark the best e5 models as Pareto
	// just because it hid the models that dominate them. It's always over
	// active parameters; the score is the picked one (Mean (Task) by default).
	const paretoScore = scoreKey ? scoreFn(scoreKey) : undefined;
	const paretoModels = paretoFrontier(rankedRows, paretoScore);
	const paretoRangesById = paretoRanges(rankedRows, paretoModels);

	return {
		...summary,
		taskTypes: taskTypesOut,
		tasks: taskNamesOut,
		tasksMeta: visibleTasks,
		customGroupings: customGroupingsOut,
		primaryMetric: lenient ? 'mean_task' : summary.primaryMetric,
		rows: q ? rankedRows.filter(matchesQuery) : rankedRows,
		paretoModels,
		paretoRanges: paretoRangesById
	};
}
