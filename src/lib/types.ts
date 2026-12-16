import type { ParetoRange } from '$lib/pareto';

export type BenchmarkAggregation =
	| 'mean_task'
	| 'mean_task_type'
	| 'task_types'
	| 'public_private'
	| 'mean_subset'
	| 'custom_groups';

// The aggregate metrics a benchmark can be scored or ranked by.
export type SummaryMetric =
	| 'mean_task'
	| 'mean_task_type'
	| 'mean_subset'
	| 'mean_public'
	| 'mean_private';

// One labeled group within a custom-grouping dimension. Mirrors the backend's
// CustomGroup — `description` is optional prose surfaced as the column
// tooltip; falls back to a generic sentence when absent.
export interface CustomGroup {
	label: string;
	description?: string | null;
	// Whole-task membership only — lets the frontend recompute
	// scoresByCustomGroup under the sidebar filters, same as scoresByTaskType.
	// Empty when the group is entirely subset-/split-scoped (see tasksComplete).
	tasks: string[];
	// False when the group has a subset-/split-scoped entry too, so `tasks`
	// doesn't fully represent its membership — filters.svelte.ts must freeze
	// (not recompute or drop) its score. Defaults to true when absent.
	tasksComplete?: boolean;
}

// A named custom dimension a benchmark declares (e.g. "Memory Type" ->
// Episodic/Dialogue/Semantic/Procedural), driving one super-header + one
// mean column per group on SummaryTable. Mirrors the backend's
// CustomGrouping. Appears on `Benchmark` (full static declaration) and on
// `BenchmarkSummary` (data-driven — only groups with computed scores).
export interface CustomGrouping {
	name: string;
	groups: CustomGroup[];
}

export interface Benchmark {
	name: string;
	displayName: string;
	version?: string | null;
	icon?: string | null;
	description: string;
	reference?: string;
	citation?: string;
	languages: string[];
	taskTypes: string[];
	// Simplified task groups (Borda-compatible buckets) this benchmark
	// touches — one of "retrieval", "classification", "pair-classification",
	// "clustering", "semantic-similarity". Drives the "Task group" facet
	// on /benchmarks. Empty when the backend hasn't populated it.
	simplifiedTaskTypes?: string[];
	tasks: string[];
	domains: string[];
	modalities: string[];
	// `false` = hidden from the curated menu; /benchmarks shows them anyway.
	displayOnLeaderboard?: boolean;
	// Names of newer benchmarks that supersede this one.
	newVersion?: string[] | null;
	// Aggregation columns this benchmark's summary table should render. Mirrors
	// `Benchmark.aggregations` upstream — frontend uses it to hide irrelevant
	// columns (ViDoRe has no per-type breakdown; RTEB has only Mean (Task)).
	aggregations: BenchmarkAggregation[];
	// Full static declaration of every custom-grouping dimension this
	// benchmark defines (with descriptions). Optional — absent on an older
	// API response or a benchmark with no custom groupings.
	customGroupings?: CustomGrouping[];
	// Whether the Zero-shot column is meaningful on this benchmark. Off for
	// ViDoRe / RTEB where task names aren't tracked in model training-data
	// annotations so every row would otherwise render as a misleading 100%.
	showZeroShot?: boolean;
	// Distinct models with at least one score on this benchmark. Surfaced on
	// the catalogue / home benchmark cards so the user can size up coverage
	// without opening each benchmark. Set by the backend from the cached
	// per-benchmark frames; `0` means unknown (cache not populated) or empty.
	numModels?: number;
	// Explicit subset of language codes for the per-language leaderboard
	// view. Mirrors `Benchmark.language_view` upstream. `'all'` means
	// "every language present"; `null`/missing means the benchmark didn't
	// opt into a per-language view and the Per-language tab should be
	// hidden entirely on this benchmark's detail page.
	languageView?: string[] | 'all' | null;
}

export type SimplifiedTaskType =
	| 'retrieval'
	| 'clustering'
	| 'classification'
	| 'semantic-similarity'
	| 'pair-classification'
	| string;

export interface TaskMeta {
	name: string;
	type: string;
	simplifiedType: SimplifiedTaskType;
	languages: string[];
	domains: string[];
	modalities: string[];
	description: string;
	reference?: string | null;
	citation?: string | null;
	// Whether the dataset is openly published. Used to recompute Mean (Public)
	// / Mean (Private) when filters narrow the task set on benchmarks that
	// declare the public_private aggregation.
	isPublic?: boolean;
	// Extended dataset metadata for the task detail card.
	sourceDataset?: string | null;
	license?: string | null;
	dateFrom?: string | null;
	dateTo?: string | null;
	annotationsCreators?: string | null;
	dialect?: string[] | null;
	sampleCreation?: string | null;
	// Primary metric the task is scored on (e.g. ``ndcg_at_10``,
	// ``cosine_spearman``). Surfaced on the /tasks card, the task detail
	// page, and the PerTaskTab column tooltip.
	mainScore?: string | null;
	// Count of distinct models that have at least one score on this task.
	numModels?: number;
}

export interface MenuEntry {
	name: string;
	description?: string;
	open?: boolean;
	children: Array<MenuEntry | Benchmark>;
}

export function isBenchmark(item: MenuEntry | Benchmark): item is Benchmark {
	return 'displayName' in item;
}

/**
 * Flatten the nested menu tree to its leaf benchmarks, preserving menu order.
 * Cached by root array identity — the menu is fetched once and held in
 * `responseCache`, so subsequent walks (compare, /tasks, /benchmarks,
 * /tasks/[name]) share one traversal instead of re-walking per page.
 */
const _flattenCache = new WeakMap<readonly MenuEntry[], Benchmark[]>();
export function flattenMenu(entries: readonly MenuEntry[]): Benchmark[] {
	const cached = _flattenCache.get(entries);
	if (cached) return cached;
	const out: Benchmark[] = [];
	const walk = (m: MenuEntry) => {
		for (const c of m.children) {
			if (isBenchmark(c)) out.push(c);
			else walk(c);
		}
	};
	for (const m of entries) walk(m);
	_flattenCache.set(entries, out);
	return out;
}

export type ModelType =
	| 'dense'
	| 'cross-encoder'
	| 'late-interaction'
	| 'sparse'
	| 'router'
	| 'hybrid';

export interface ModelMeta {
	name: string;
	displayName: string;
	org: string;
	url?: string;
	zeroShotPct: number;
	// Nullable: backend emits `null` for proprietary models that don't
	// publish param counts.
	activeParamsB: number | null;
	totalParamsB: number | null;
	// Nullable: backend returns `null` for models whose ModelMeta doesn't
	// pin these down (mostly proprietary entries with no published spec).
	embeddingDim: number | null;
	maxTokens: number | null;
	releaseDate?: string;
	modelType: ModelType;
	instructionTuned: boolean;
	openWeights: boolean;
	// Openness ("OSAI index"-style): a per-dimension breakdown of how open the
	// model is, plus a 0–6 summary score. Both optional — older cached payloads
	// or a not-yet-updated API omit them, and the UI must degrade gracefully.
	// Dimension keys: "open weights", "open license", "open training code",
	// "open training data", "paper", "model card" (model card is always true).
	openness?: Record<string, boolean> | null;
	opennessScore?: number | null;
	sentenceTransformersCompatible: boolean;
	// Modalities the model can encode (e.g. ["text"], ["text", "image"]).
	// Defaults to ["text"] when the upstream ModelMeta omits the field.
	modalities?: string[];
	// Display labels (e.g. "English", "Mandarin Chinese") for the
	// languages this model targets. Empty when the upstream meta
	// declares no language scope. Used by the /models filter sidebar.
	languages?: string[];
	citation?: string | null;
	// Extended metadata, all optional. Surfaced on the model detail card.
	memoryUsageMb?: number | null;
	license?: string | null;
	publicTrainingCode?: string | null;
	publicTrainingData?: string | null;
	adaptedFrom?: string | null;
	supersededBy?: string | null;
	extraRequirementsGroups?: string[] | null;
	trainingDatasets?: string[] | null;
}

export interface SummaryRow {
	rank: number;
	model: ModelMeta;
	zeroShotPct: number;
	// Nullable: see ModelMeta — proprietary models leave param counts /
	// architectural specs blank.
	activeParamsB: number | null;
	totalParamsB: number | null;
	embeddingDim: number | null;
	maxTokens: number | null;
	// `null` when the model is missing any task / task-type cell. Don't average
	// partial coverage — it would silently outrank fully-evaluated peers.
	// `meanTask` holds the benchmark's primary metric, which isn't always the
	// mean over tasks — see `BenchmarkSummary.primaryMetric`.
	meanTask: number | null;
	meanTaskType: number | null;
	// Public/Private split means for benchmarks that hold out a private task
	// subset (ViDoRe family). `null` for benchmarks without that split.
	meanPublic?: number | null;
	meanPrivate?: number | null;
	// Bradley-Terry ("BT score") rating from per-task head-to-head wins, centered on
	// 1000 over all models (partial ones included, so full ones sit above it), with a 95% bootstrap interval (`mteb/benchmarks/_bradley_terry.py`).
	// Computed by the API over the full task set and kept as-is under sidebar
	// filters (no client-side refit). Absent on an older API response.
	btScore?: number | null;
	btScoreLow?: number | null;
	btScoreHigh?: number | null;
	// Frontend-only, set by `applyFilters` when ranking by Elo: the ranks this
	// row's 95% interval allows among the scored rows in view, `[best, worst]`
	// (`rankRanges` in `$lib/score`). Absent when it is a single rank.
	rankRange?: [number, number];
	// Frontend-only, set by `applyFilters`: Borda points over the visible tasks
	// and rows (sum over tasks of the number of models ranked below; ties split).
	bordaPoints?: number;
	// Frontend-only, set by `applyFilters`: whether the row has a score on
	// every task of the benchmark / every visible task. A partial row shows
	// no BT / Borda score and is ranked after every scored row (`scoreOf`,
	// `unscoredLast` in `$lib/score`).
	// Absent means not checked, treated as complete.
	coverage?: { benchmark: boolean; visible: boolean };
	scoresByTaskType: Record<string, number>;
	// Flat per-task mean (averaged across subsets / languages). Drives
	// every existing per-task UI; the language filter overrides via
	// the lazy /per-task endpoint when it lands.
	scoresByTask: Record<string, number>;
	// task -> subset -> score; only for benchmarks that weight subsets equally.
	scoresBySubset?: Record<string, Record<string, number>> | null;
	// dimension name -> group label -> score, for benchmarks that declare
	// custom groupings. A group needs a score for each of its tasks, also under
	// the language filter, which the server applies. The client-side
	// task-type/domain/modality sidebar filters recompute it too, via
	// CustomGroup.tasks (see filters.svelte.ts's customGroupTaskLookup) —
	// except for scoped (tasksComplete === false) groups, which stay frozen
	// at their server value since their full membership isn't sent.
	scoresByCustomGroup?: Record<string, Record<string, number>>;
	// Tasks (within this benchmark) the model declares in its training
	// datasets — used by PerTaskTab to surface a ⚠️ next to scores that
	// the model isn't zero-shot on.
	trainedOnTasks?: string[];
	// Experiment kwargs that produced this row — present only for variant
	// rows (e.g. `{ colbert: true, use_image_modality: false }`). `null` for
	// the canonical base-model row. Multiple rows can share the same
	// `model.name`, distinguished only by `experiments`. Frontend may badge
	// or filter these as ablations without affecting the rest of the schema.
	experiments?: Record<string, unknown> | null;
}

export interface BenchmarkSummary {
	benchmarkName: string;
	taskTypes: string[];
	tasks: string[];
	tasksMeta: TaskMeta[];
	rows: SummaryRow[];
	// Mirrors the Benchmark.aggregations declaration so SummaryTable knows
	// which columns to render without inspecting the score data itself.
	aggregations: BenchmarkAggregation[];
	// Data-driven view of the benchmark's custom-grouping dimensions — only
	// groups that actually have computed scores (mirrors `taskTypes`'
	// relationship to the per-task-type summary columns). Optional — absent
	// on an older API response.
	customGroupings?: CustomGrouping[];
	// Mirrors `Benchmark.showZeroShot` — SummaryTable hides the Zero-shot
	// column when False (ViDoRe / RTEB, where the metric is uniformly 100%).
	showZeroShot?: boolean;
	// How the backend scores and ranks the rows; `$lib/ranking` applies the
	// same rules when the task set is narrowed. Absent on an older API.
	// Tasks that count towards the means and the rank (RTEB: public ones only).
	rankedTasks?: string[];
	// The metric in `meanTask`. `applyFilters` sets it to `mean_task` under a
	// language filter, where the API sends the mean over tasks instead.
	primaryMetric?: SummaryMetric | null;
	// Metrics the rank is based on, in order; empty when ranked by Borda count.
	sortBy?: SummaryMetric[];
	// task -> subsets that count towards Mean (Subset).
	subsetsByTask?: Record<string, string[]> | null;
	// Frontend-only, set by `applyFilters`: `rowId`s on the size vs.
	// Mean (Task) Pareto frontier of the filtered rows (see `$lib/pareto`).
	// Computed before the name search narrows rows, so searching doesn't
	// promote a model onto the frontier.
	paretoModels?: ReadonlySet<string>;
	// Frontend-only, set alongside `paretoModels`: each frontier row's range of
	// size budgets it's the best pick for (see `ParetoRange` in `$lib/pareto`).
	paretoRanges?: ReadonlyMap<string, ParetoRange>;
}

// `/v1/benchmarks/{name}/per-language` payload — one row per (model,
// experiment variant) with its mean main_score per language label (e.g.
// "English" → 0.732). Loaded lazily by PerLanguageTab on mount. Keys match
// the language labels emitted on `Benchmark.languages` / `TaskMeta.languages`
// so joins are direct. Same (model, experiments) granularity as `SummaryRow`
// — match a row here to its `SummaryRow` via `rowId()`, not `modelName` alone.
export interface BenchmarkPerLanguageRow {
	modelName: string;
	scoresByLanguage: Record<string, number>;
	experiments?: Record<string, unknown> | null;
}
export interface BenchmarkPerLanguage {
	benchmarkName: string;
	rows: BenchmarkPerLanguageRow[];
}

// Slim per-size-bucket response from `/benchmarks/{name}/leaders` —
// used by the home page so we don't have to pull a full /scores
// payload (several MB on multilingual benchmarks) just to render
// 4 mini-leaderboard rows.
export interface LeaderModel {
	experiments?: Record<string, unknown> | null;
	// Canonical `org/name` HuggingFace identifier. Consumers split on
	// `/` (via `splitModelName` in `$lib/format`) when they need
	// display-only segments.
	name: string;
	modelType: ModelType;
}
export interface LeaderRow {
	rank: number;
	model: LeaderModel;
	meanTask: number | null;
	totalParamsB: number | null;
}
export interface BucketLeader {
	min: number;
	/** `null` means "open-ended" (>= min). */
	max: number | null;
	leader: LeaderRow | null;
}
export interface BenchmarkLeaders {
	benchmarkName: string;
	buckets: BucketLeader[];
}

export interface TaskScoreRow {
	experiments?: Record<string, unknown> | null;
	rank: number;
	model: ModelMeta;
	// `null` when the model wasn't evaluated on every subset of this task —
	// rendering a partial-coverage mean would falsely outrank fully-scored
	// peers, so the API leaves it blank. Each subset's contribution is the
	// mean across its splits.
	score: number | null;
	// Nested map: subset → split → score. Missing inner keys mean the
	// model wasn't evaluated on that (subset, split) cell. The frontend
	// can pivot either axis off this one payload.
	subsetScores: Record<string, Record<string, number>>;
	benchmarks: string[];
	// Three-state per-task training-overlap signal from the backend:
	//   true  → task is in `model.trainingDatasets` (matches PerTaskTab's ⚠️)
	//   false → model declared its training data and this task isn't in it
	//   null  → model didn't declare `trainingDatasets` (rendered as NA)
	trainedOn: boolean | null;
}

export interface TaskScores {
	task: TaskMeta;
	benchmarks: string[];
	subsets: string[];
	// Distinct splits observed across every model's scores. Most tasks
	// only have ``["test"]``; tasks declaring multiple ``eval_splits``
	// (e.g. MassiveIntentClassification) surface both.
	splits: string[];
	// What a run needs for a score, including subsets and splits that no model
	// has results for. Absent on an older API.
	requiredSubsets?: string[];
	requiredSplits?: string[];
	rows: TaskScoreRow[];
}

export interface ModelScoreRow {
	experiments?: Record<string, unknown> | null;
	benchmarkName: string;
	benchmarkDisplayName: string;
	rank: number;
	totalModels: number;
	meanTask: number | null;
	meanTaskType: number | null;
	zeroShotPct: number;
	taskTypes: string[];
	scoresByTaskType: Record<string, number>;
}

export interface ModelScores {
	model: ModelMeta;
	rows: ModelScoreRow[];
}

// --- /v1/tasks/{name}/descriptive_statistics ----------------------------
// Snake_case is intentional: the backend ships these via TypedDicts (not
// pydantic models with camelCase aliases), so the wire shape mirrors the
// Python attribute names verbatim. See `mteb/types/statistics.py` for the
// authoritative shapes.
//
// Per-task shapes are discriminated by `TaskMeta.type` from `/tasks/{name}`,
// but the frontend renderer reads them structurally — it iterates the
// object's keys and surfaces any present `*_statistics` block — so new
// task-type stats classes added on the backend are forward-compatible
// without a frontend change.

export interface TextStatistics {
	total_text_length: number;
	min_text_length: number;
	average_text_length: number;
	max_text_length: number;
	unique_texts: number;
}

export interface ImageStatistics {
	min_image_width: number;
	average_image_width: number;
	max_image_width: number;
	min_image_height: number;
	average_image_height: number;
	max_image_height: number;
	unique_images: number;
}

export interface AudioStatistics {
	total_duration_seconds: number;
	min_duration_seconds: number;
	average_duration_seconds: number;
	max_duration_seconds: number;
	unique_audios: number;
	average_sampling_rate: number;
	// Backend keys these by int (sampling rate Hz); JSON forces string keys.
	sampling_rates: Record<string, number>;
}

export interface VideoStatistics {
	total_duration_seconds: number | null;
	total_frames: number | null;
	min_width: number | null;
	average_width: number | null;
	max_width: number | null;
	min_height: number | null;
	average_height: number | null;
	max_height: number | null;
	min_duration_seconds: number | null;
	average_duration_seconds: number | null;
	max_duration_seconds: number | null;
	unique_videos: number;
	average_fps: number | null;
	fps: Record<string, number>;
	min_resolution: [number, number] | null;
	average_resolution: [number, number] | null;
	max_resolution: [number, number] | null;
	resolutions: Record<string, number>;
}

export interface ScoreStatistics {
	min_score: number;
	avg_score: number;
	max_score: number;
}

export interface LabelStatistics {
	min_labels_per_text: number;
	average_label_per_text: number;
	max_labels_per_text: number;
	unique_labels: number;
	// Nested: { "<label>": { "count": N } } — the inner dict is a small
	// metadata bag so the backend can grow it without bumping the schema.
	labels: Record<string, Record<string, number>>;
}

export interface RelevantDocsStatistics {
	num_relevant_docs: number;
	min_relevant_docs_per_query: number;
	average_relevant_docs_per_query: number;
	max_relevant_docs_per_query: number;
	unique_relevant_docs: number;
}

export interface TopRankedStatistics {
	num_top_ranked: number;
	min_top_ranked_per_query: number;
	average_top_ranked_per_query: number;
	max_top_ranked_per_query: number;
}

// --- Per-task split-level shapes (mirror mteb/types/statistics.py) ---------

export interface AnySTSDescriptiveStatistics {
	num_samples: number;
	number_of_characters: number | null;
	unique_pairs: number | null;
	text1_statistics: TextStatistics | null;
	text2_statistics: TextStatistics | null;
	image1_statistics: ImageStatistics | null;
	image2_statistics: ImageStatistics | null;
	audio1_statistics: AudioStatistics | null;
	audio2_statistics: AudioStatistics | null;
	video1_statistics: VideoStatistics | null;
	video2_statistics: VideoStatistics | null;
	label_statistics: ScoreStatistics;
}
// Aggregate (top-level) shape: base fields plus an optional per-`hf_subset`
// breakdown for multilingual datasets. Subset entries carry only the base
// fields — no further nesting.
export interface AnySTSStatistics extends AnySTSDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, AnySTSDescriptiveStatistics>;
}

export interface BitextDescriptiveStatistics {
	num_samples: number;
	number_of_characters: number;
	unique_pairs: number;
	sentence1_statistics: TextStatistics;
	sentence2_statistics: TextStatistics;
}
export interface BitextStatistics extends BitextDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, BitextDescriptiveStatistics>;
}

export interface ClassificationDescriptiveStatistics {
	num_samples: number;
	samples_in_train: number | null;
	text_statistics: TextStatistics | null;
	image_statistics: ImageStatistics | null;
	audio_statistics: AudioStatistics | null;
	video_statistics: VideoStatistics | null;
	label_statistics: LabelStatistics;
}
export interface ClassificationStatistics extends ClassificationDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, ClassificationDescriptiveStatistics>;
}

export interface RegressionDescriptiveStatistics {
	num_samples: number;
	samples_in_train: number | null;
	text_statistics: TextStatistics | null;
	image_statistics: ImageStatistics | null;
	audio_statistics: AudioStatistics | null;
	video_statistics: VideoStatistics | null;
	values_statistics: ScoreStatistics;
}
export interface RegressionStatistics extends RegressionDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, RegressionDescriptiveStatistics>;
}

export interface ClusteringDescriptiveStatistics {
	num_samples: number;
	text_statistics: TextStatistics | null;
	image_statistics: ImageStatistics | null;
	audio_statistics: AudioStatistics | null;
	video_statistics: VideoStatistics | null;
	label_statistics: LabelStatistics;
}
export interface ClusteringStatistics extends ClusteringDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, ClusteringDescriptiveStatistics>;
}

export interface ClusteringFastDescriptiveStatistics {
	num_samples: number;
	text_statistics: TextStatistics | null;
	image_statistics: ImageStatistics | null;
	audio_statistics: AudioStatistics | null;
	video_statistics: VideoStatistics | null;
	labels_statistics: LabelStatistics;
}
export interface ClusteringFastStatistics extends ClusteringFastDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, ClusteringFastDescriptiveStatistics>;
}

export interface PairClassificationDescriptiveStatistics {
	num_samples: number;
	number_of_characters: number | null;
	unique_pairs: number | null;
	text1_statistics: TextStatistics | null;
	image1_statistics: ImageStatistics | null;
	audio1_statistics: AudioStatistics | null;
	video1_statistics: VideoStatistics | null;
	text2_statistics: TextStatistics | null;
	image2_statistics: ImageStatistics | null;
	audio2_statistics: AudioStatistics | null;
	video2_statistics: VideoStatistics | null;
	labels_statistics: LabelStatistics;
}
export interface PairClassificationStatistics extends PairClassificationDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, PairClassificationDescriptiveStatistics>;
}

export interface ZeroShotClassificationDescriptiveStatistics {
	num_samples: number;
	text_statistics: TextStatistics | null;
	image_statistics: ImageStatistics | null;
	audio_statistics: AudioStatistics | null;
	video_statistics: VideoStatistics | null;
	label_statistics: LabelStatistics;
	candidates_labels_text_statistics: TextStatistics;
}
export interface ZeroShotClassificationStatistics extends ZeroShotClassificationDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, ZeroShotClassificationDescriptiveStatistics>;
}

export interface RetrievalDescriptiveStatistics {
	num_samples: number;
	num_queries: number;
	num_documents: number;
	number_of_characters: number;
	documents_text_statistics: TextStatistics | null;
	documents_image_statistics: ImageStatistics | null;
	documents_audio_statistics: AudioStatistics | null;
	documents_video_statistics: VideoStatistics | null;
	queries_text_statistics: TextStatistics | null;
	queries_image_statistics: ImageStatistics | null;
	queries_audio_statistics: AudioStatistics | null;
	queries_video_statistics: VideoStatistics | null;
	relevant_docs_statistics: RelevantDocsStatistics;
	top_ranked_statistics: TopRankedStatistics | null;
}
export interface RetrievalStatistics extends RetrievalDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, RetrievalDescriptiveStatistics>;
}

export interface SummarizationDescriptiveStatistics {
	num_samples: number;
	number_of_characters: number;
	text_statistics: TextStatistics;
	human_summaries_statistics: TextStatistics;
	machine_summaries_statistics: TextStatistics;
	score_statistics: ScoreStatistics;
}
export interface SummarizationStatistics extends SummarizationDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, SummarizationDescriptiveStatistics>;
}

export interface ImageTextPairClassificationDescriptiveStatistics {
	num_samples: number;
	text_statistics: TextStatistics;
	image_statistics: ImageStatistics;
}
export interface ImageTextPairClassificationStatistics extends ImageTextPairClassificationDescriptiveStatistics {
	hf_subset_descriptive_stats?: Record<string, ImageTextPairClassificationDescriptiveStatistics>;
}

// Union of every per-split shape returned at the top level of
// `/tasks/{name}/descriptive_statistics`. Discriminating up-front (via
// `TaskMeta.type`) is not enough — at least one task (`AJGT`) ships fields
// the schema doesn't declare (`number_texts_intersect_with_train`), and the
// renderer iterates known `*_statistics` keys structurally rather than
// type-narrowing, so we widen here for the consumer.
export type TaskSplitStatistics =
	| AnySTSStatistics
	| BitextStatistics
	| ClassificationStatistics
	| RegressionStatistics
	| ClusteringStatistics
	| ClusteringFastStatistics
	| PairClassificationStatistics
	| ZeroShotClassificationStatistics
	| RetrievalStatistics
	| SummarizationStatistics
	| ImageTextPairClassificationStatistics;

// Top-level API shape: split name → stats. Multilingual datasets carry an
// additional `hf_subset_descriptive_stats` map alongside the same aggregate
// fields — there's no separate wrapper shape.
export type TaskDescriptiveStats = Record<string, TaskSplitStatistics>;

export function hasSubsets(
	s: TaskSplitStatistics
): s is TaskSplitStatistics & { hf_subset_descriptive_stats: Record<string, unknown> } {
	return (
		'hf_subset_descriptive_stats' in s &&
		(s as { hf_subset_descriptive_stats?: unknown }).hf_subset_descriptive_stats != null
	);
}

export interface TaskFilters {
	languages?: string[];
	types?: string[];
	domains?: string[];
	modalities?: string[];
	categories?: string[];
	name?: string;
}

export interface ModelFilters {
	modelTypes?: string[];
	frameworks?: string[];
	openWeights?: boolean;
	instructionTuned?: boolean;
	minParamsB?: number;
	maxParamsB?: number;
	modalities?: string[];
	exclusiveModality?: boolean;
	name?: string;
}
