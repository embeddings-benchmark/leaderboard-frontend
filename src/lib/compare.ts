// Pure logic for /compare: the default comparison (models, benchmarks,
// tasks) and the numbers each section shows. The page wires these to the
// loaded data; everything here is testable without a browser.
import type { Benchmark, BenchmarkSummary, ModelMeta, SummaryRow, TaskScores } from '$lib/types';
import { rowId } from '$lib/format';
import { fmtMetric } from '$lib/metric';

/**
 * The default comparison, picked from the live results for coverage: an omni
 * model (text, image, audio, video), a strong text model, and the small model
 * with BT scores on the most default benchmarks (incl. ViDoRe v3.1's held-out
 * split). Absent ones (e.g. in mocks) fall back to the focus benchmark's top 2.
 */
export const DEFAULT_MODELS = [
	'jinaai/jina-embeddings-v5-omni-small',
	'Qwen/Qwen3-Embedding-8B',
	'google/embeddinggemma-300m'
];

/**
 * The "Across benchmarks" plot: one group per modality or domain, each with
 * the benchmarks it reads from. Benchmarks the API doesn't know are dropped.
 */
export interface BenchmarkGroup {
	title: string;
	kind: 'modality' | 'domain' | 'skill' | 'other';
	benchmarks: string[];
}
export const DEFAULT_GROUPS: BenchmarkGroup[] = [
	{ title: 'Text', kind: 'modality', benchmarks: ['MTEB(Multilingual, v2.1)', 'MTEB(eng, v2)'] },
	{ title: 'Visual document retrieval', kind: 'modality', benchmarks: ['ViDoRe(v3.1)'] },
	{ title: 'Image', kind: 'modality', benchmarks: ['MIEB(Multilingual)'] },
	{ title: 'Audio', kind: 'modality', benchmarks: ['MAEB(v1)'] },
	{ title: 'Video', kind: 'modality', benchmarks: ['MVEB(v1)'] },
	{ title: 'Law', kind: 'domain', benchmarks: ['MTEB(Law, v1)'] },
	{ title: 'Healthcare', kind: 'domain', benchmarks: ['RTEB(Health, beta)'] },
	{ title: 'Finance', kind: 'domain', benchmarks: ['RTEB(fin, beta)'] },
	{ title: 'Code', kind: 'domain', benchmarks: ['MTEB(Code, v1)'] },
	{ title: 'Reasoning', kind: 'skill', benchmarks: ['BRIGHT'] },
	{ title: 'Instruction following', kind: 'skill', benchmarks: ['FollowIR'] },
	{ title: 'Long context', kind: 'skill', benchmarks: ['LongEmbed'] }
];
export const DEFAULT_BENCHMARKS = DEFAULT_GROUPS.flatMap((g) => g.benchmarks);

/** Benchmark the languages and task-type sections read from by default. */
export const DEFAULT_FOCUS = 'MTEB(Multilingual, v2.1)';

/** Default benchmark for the public vs. held-out check (`?heldout=` picks another). */
export const HELD_OUT_BENCHMARK = 'ViDoRe(v3.1)';

/**
 * Tasks the "Selected tasks" section starts with: one per area of the plot
 * (multilingual retrieval, STS, law, medicine, code, documents, long context,
 * instructions), each scored for most default models. Tasks outside the
 * loaded benchmarks are skipped.
 */
export const DEFAULT_TASKS = [
	'MIRACLRetrievalHardNegatives',
	'BelebeleRetrieval',
	'STS22.v2',
	'TRECCOVID'
];

/** The two benchmark plots on /compare. */
export type CompareSection = 'modality' | 'domain';

/**
 * Which plot a benchmark belongs to: a default group's own section
 * (retrieval skills sit with the domains), else by its modalities: anything
 * beyond text is shown with the modalities, text-only with the domains.
 */
export function sectionOf(name: string, modalities: readonly string[] = ['text']): CompareSection {
	const g = DEFAULT_GROUPS.find((g) => g.benchmarks.includes(name));
	if (g) return g.kind === 'modality' ? 'modality' : 'domain';
	return modalities.some((m) => m !== 'text') ? 'modality' : 'domain';
}

/**
 * Groups for one plot: the default groups of that section that are in
 * `names`, in default order, then anything else under "Other benchmarks".
 */
export function groupBenchmarks(
	names: readonly string[],
	section: CompareSection,
	modalitiesOf: (name: string) => readonly string[] | undefined = () => undefined
): BenchmarkGroup[] {
	const mine = names.filter((n) => sectionOf(n, modalitiesOf(n)) === section);
	const wanted = new Set(mine);
	const out: BenchmarkGroup[] = [];
	const placed = new Set<string>();
	for (const g of DEFAULT_GROUPS) {
		const benchmarks = g.benchmarks.filter((b) => wanted.has(b));
		for (const b of benchmarks) placed.add(b);
		if (benchmarks.length) out.push({ ...g, benchmarks });
	}
	const rest = mine.filter((n) => !placed.has(n));
	if (rest.length) out.push({ title: 'Other benchmarks', kind: 'other', benchmarks: rest });
	return out;
}

/** Whether a model can encode every modality a benchmark uses. */
export function supportsBenchmark(model: Pick<ModelMeta, 'modalities'>, b: Benchmark): boolean {
	const has = new Set(model.modalities ?? ['text']);
	return (b.modalities ?? ['text']).every((m) => has.has(m));
}

/** Whether a row has a score on every task of the benchmark. */
export function isComplete(row: SummaryRow, summary: BenchmarkSummary): boolean {
	return summary.tasks.every((t) => typeof row.scoresByTask[t] === 'number');
}

/** A model's cell in the "Across benchmarks" plot. */
export type BenchCell =
	| {
			kind: 'score';
			bt: number;
			lo: number | null;
			hi: number | null;
			rank: number;
			total: number;
			zeroShot: number;
	  }
	| { kind: 'partial'; scored: number; total: number; zeroShot: number }
	| { kind: 'unsupported' }
	| { kind: 'missing' };

/**
 * BT score, interval and rank (by BT, among the models with a BT score) for
 * one model on one benchmark. Partial rows get no BT score, matching the
 * leaderboard table.
 */
export function benchCell(
	summary: BenchmarkSummary,
	row: SummaryRow | undefined,
	supported: boolean
): BenchCell {
	if (!row) return supported ? { kind: 'missing' } : { kind: 'unsupported' };
	if (!isComplete(row, summary) || typeof row.btScore !== 'number') {
		const scored = summary.tasks.filter((t) => typeof row.scoresByTask[t] === 'number').length;
		return { kind: 'partial', scored, total: summary.tasks.length, zeroShot: row.zeroShotPct };
	}
	const rated = summary.rows.filter((r) => typeof r.btScore === 'number' && isComplete(r, summary));
	const bt = row.btScore;
	return {
		kind: 'score',
		bt,
		lo: row.btScoreLow ?? null,
		hi: row.btScoreHigh ?? null,
		rank: 1 + rated.filter((r) => (r.btScore as number) > bt).length,
		total: rated.length,
		zeroShot: row.zeroShotPct
	};
}

/** A model on one language, relative to every model scored on it. */
export interface LanguageStanding {
	language: string;
	score: number;
	/** 1 = best of the field on this language. */
	rank: number;
	/** Models with a score on this language. */
	total: number;
	/** score − the field's median score on this language. */
	vsMedian: number;
}
export interface LanguageExtremes {
	strongest: LanguageStanding[];
	weakest: LanguageStanding[];
}

function median(sorted: readonly number[]): number {
	const m = sorted.length >> 1;
	return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

/**
 * A model's `n` relatively strongest and weakest languages, over the given
 * languages only (so every compared model is judged on the same set).
 *
 * Relative, not absolute: raw per-language scores mostly say which languages
 * are hard (low-resource ones sit at the bottom for every model). Each
 * language is placed by the model's percentile among `field` (every model's
 * scores, the model itself included), then by its gap to the field's median.
 */
export function languageExtremes(
	scores: Readonly<Record<string, number>>,
	field: readonly Readonly<Record<string, number>>[],
	languages: readonly string[],
	n = 5
): LanguageExtremes {
	const standings: (LanguageStanding & { pct: number })[] = [];
	for (const language of languages) {
		const score = scores[language];
		if (typeof score !== 'number') continue;
		const all = field
			.map((s) => s[language])
			.filter((v): v is number => typeof v === 'number')
			.sort((a, b) => a - b);
		if (all.length < 2) continue;
		const rank = all.filter((v) => v > score).length + 1;
		standings.push({
			language,
			score,
			rank,
			total: all.length,
			vsMedian: score - median(all),
			pct: (rank - 1) / (all.length - 1)
		});
	}
	standings.sort(
		(a, b) => a.pct - b.pct || b.vsMedian - a.vsMedian || a.language.localeCompare(b.language)
	);
	const k = Math.min(n, Math.floor(standings.length / 2));
	const strip = (s: LanguageStanding & { pct: number }): LanguageStanding => ({
		language: s.language,
		score: s.score,
		rank: s.rank,
		total: s.total,
		vsMedian: s.vsMedian
	});
	return {
		strongest: standings.slice(0, k).map(strip),
		weakest: standings
			.slice(standings.length - k)
			.reverse()
			.map(strip)
	};
}

/**
 * Languages covered by at least `minTasks` of the benchmark's tasks: a
 * language seen in a single bitext pair says little about a model.
 */
export function wellCoveredLanguages(summary: BenchmarkSummary, minTasks = 3): string[] {
	const count = new Map<string, number>();
	for (const t of summary.tasksMeta) {
		for (const l of new Set(t.languages ?? [])) count.set(l, (count.get(l) ?? 0) + 1);
	}
	return [...count].filter(([, c]) => c >= minTasks).map(([l]) => l);
}

/** One model on the public vs. held-out plot (mean scores, 0–100). */
export interface HeldOutPoint {
	id: string;
	label: string;
	/** Mean over the held-out (private) tasks. */
	heldOut: number;
	/** Mean over the public tasks. */
	public: number;
}
export interface HeldOutFit {
	points: HeldOutPoint[];
	/** public ≈ intercept + slope · heldOut, least squares over `points`. */
	slope: number;
	intercept: number;
	/** Standard deviation of the residuals: the usual distance off the line. */
	residualSd: number;
}

/**
 * Whether a benchmark has both public and private (held-out) tasks, given
 * the names of every private task in the catalog.
 */
export function hasHeldOutSplit(b: Benchmark, privateTasks: ReadonlySet<string>): boolean {
	const priv = b.tasks.filter((t) => privateTasks.has(t)).length;
	return priv > 0 && priv < b.tasks.length;
}

/**
 * A run's mean score (0–100) over a benchmark's public tasks and over its
 * private ones, from the per-task scores. `null` without both kinds of task,
 * or when the run misses any of them (a partial mean would skew the fit).
 */
export function publicPrivateMeans(
	row: SummaryRow,
	summary: BenchmarkSummary
): Pick<HeldOutPoint, 'heldOut' | 'public'> | null {
	const priv = new Set(summary.tasksMeta.filter((t) => t.isPublic === false).map((t) => t.name));
	const pub = summary.tasks.filter((t) => !priv.has(t));
	const held = summary.tasks.filter((t) => priv.has(t));
	if (pub.length === 0 || held.length === 0) return null;
	const mean = (tasks: string[]) => {
		let sum = 0;
		for (const t of tasks) {
			const v = row.scoresByTask[t];
			if (typeof v !== 'number') return null;
			sum += v;
		}
		return (sum / tasks.length) * 100;
	};
	const p = mean(pub);
	const h = mean(held);
	return p === null || h === null ? null : { public: p, heldOut: h };
}

/**
 * Public vs. held-out fit over every model with both means. The two subsets
 * hold different tasks, so their scores aren't on one scale and a plain
 * difference means nothing; what the field predicts does: a model well
 * above the line scores higher on the public tasks than its held-out score
 * predicts, a sign of tuning to the public data. `null` under 5 models.
 */
export function heldOutFit(summary: BenchmarkSummary): HeldOutFit | null {
	const points: HeldOutPoint[] = [];
	for (const r of summary.rows) {
		// Base runs only: variants would weigh a model twice.
		if (r.experiments && Object.keys(r.experiments).length) continue;
		const m = publicPrivateMeans(r, summary);
		if (m) points.push({ id: r.model.name, label: r.model.displayName, ...m });
	}
	if (points.length < 5) return null;
	const n = points.length;
	const mx = points.reduce((a, p) => a + p.heldOut, 0) / n;
	const my = points.reduce((a, p) => a + p.public, 0) / n;
	let sxy = 0;
	let sxx = 0;
	for (const p of points) {
		sxy += (p.heldOut - mx) * (p.public - my);
		sxx += (p.heldOut - mx) ** 2;
	}
	const slope = sxx > 0 ? sxy / sxx : 0;
	const intercept = my - slope * mx;
	const ss = points.reduce((a, p) => a + (p.public - intercept - slope * p.heldOut) ** 2, 0);
	return { points, slope, intercept, residualSd: Math.sqrt(ss / Math.max(n - 2, 1)) };
}

/** How far a model sits above (+) or below (−) the fitted line. */
export function heldOutResidual(fit: HeldOutFit, p: Pick<HeldOutPoint, 'heldOut' | 'public'>) {
	return p.public - (fit.intercept + fit.slope * p.heldOut);
}

/**
 * Modalities as prose: "images", "audio or video", "text, images or audio".
 * Used after "can't encode", so the list reads as alternatives.
 */
export function modalityList(modalities: readonly string[]): string {
	const nouns = modalities.map((m) => (m === 'image' ? 'images' : m));
	if (nouns.length <= 1) return nouns.join('');
	return `${nouns.slice(0, -1).join(', ')} or ${nouns[nouns.length - 1]}`;
}

/**
 * LongEmbed's synthetic tasks: the same retrieval at fixed context lengths,
 * one split per length (`test_256` … `test_32768`).
 */
export const LONG_CONTEXT_TASKS = ['LEMBNeedleRetrieval', 'LEMBPasskeyRetrieval'];

export interface ContextCurves {
	/** Context lengths in tokens, ascending. */
	lengths: number[];
	/** Per requested run: mean score (0–100) over the tasks at each length; `null` where any is missing. */
	curves: ((number | null)[] | null)[];
}

/** Score by context length for each run id, averaged over `tasks`. */
export function contextCurves(tasks: readonly TaskScores[], ids: readonly string[]): ContextCurves {
	const lengths = [
		...new Set(
			tasks.flatMap((t) =>
				(t.splits ?? []).map((s) => Number(/^test_(\d+)$/.exec(s)?.[1])).filter((n) => n > 0)
			)
		)
	].sort((a, b) => a - b);
	const byRun = tasks.map((t) => new Map((t.rows ?? []).map((r) => [rowId(r), r])));
	const curves = ids.map((id) => {
		const rows = byRun.map((m) => m.get(id));
		if (rows.some((r) => !r)) return null;
		return lengths.map((len) => {
			let sum = 0;
			for (const r of rows) {
				const subsets = Object.values(r!.subsetScores);
				const v = subsets.length === 1 ? subsets[0][`test_${len}`] : undefined;
				if (typeof v !== 'number') return null;
				sum += v;
			}
			return (sum / rows.length) * 100;
		});
	});
	return { lengths, curves };
}

/**
 * The metric a benchmark's scores are in: its tasks' main score when they
 * share one ("nDCG@10"), else "Mean of main scores".
 */
export function benchmarkMetric(summary: Pick<BenchmarkSummary, 'tasksMeta'>): string {
	const keys = new Set(summary.tasksMeta.map((t) => t.mainScore).filter(Boolean));
	return keys.size === 1 ? fmtMetric([...keys][0]) : 'Mean of main scores';
}
