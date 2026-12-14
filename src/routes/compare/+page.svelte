<script lang="ts">
	// /compare reads like a model release built from leaderboard data: specs,
	// BT scores across modalities and domains (with their
	// intervals and zero-shot share), a held-out check, languages, task types
	// and a few hand-picked tasks. Every section is computed, none is prose,
	// and the models, benchmarks and tasks are editable and kept in the URL.
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import {
		loadBenchmarks,
		loadModels,
		loadPerLanguage,
		loadSummary,
		loadTaskScores,
		loadTasks
	} from '$lib/data/service';
	import ContextLengthChart from '$lib/components/ContextLengthChart.svelte';
	import HeldOutScatter from '$lib/components/HeldOutScatter.svelte';
	import RadarChart from '$lib/components/RadarChart.svelte';
	import DotRows, { type DotGroup, type DotSeries } from '$lib/components/DotRows.svelte';
	import ScoreExplainer from '$lib/components/ScoreExplainer.svelte';
	import { scoreInfo } from '$lib/score';
	import ModalityIcon from '$lib/components/ModalityIcon.svelte';
	import OnThisPage from '$lib/components/OnThisPage.svelte';
	import OpennessHoverPortal from '$lib/components/OpennessHoverPortal.svelte';
	import TaskHoverPortal from '$lib/components/TaskHoverPortal.svelte';
	import { fmtMetric } from '$lib/metric';
	import OpennessMeter from '$lib/components/OpennessMeter.svelte';
	import ScrollToTopButton from '$lib/components/ScrollToTopButton.svelte';
	import ShareMeta from '$lib/components/ShareMeta.svelte';
	import ShareUrlButton from '$lib/components/ShareUrlButton.svelte';
	import Check from 'lucide-svelte/icons/check';
	import X from 'lucide-svelte/icons/x';
	import type {
		Benchmark,
		BenchmarkPerLanguage,
		BenchmarkSummary,
		ModelMeta,
		TaskMeta,
		TaskScores,
		SummaryRow
	} from '$lib/types';
	import {
		baseModelName,
		benchmarkLabel,
		benchmarkVersion,
		experimentLabel,
		fmtParamsCompact,
		humanizeType,
		missingModalities,
		modelPath,
		rowId,
		slug,
		sortModalities
	} from '$lib/format';
	import { opennessDimensions, opennessScore, OPENNESS_DIMENSIONS } from '$lib/openness';
	import { taskTypesFor } from '$lib/ranking';
	import { updateUrl } from '$lib/url-state';
	import {
		benchCell,
		benchmarkMetric,
		contextCurves,
		LONG_CONTEXT_TASKS,
		DEFAULT_BENCHMARKS,
		DEFAULT_FOCUS,
		DEFAULT_MODELS,
		DEFAULT_TASKS,
		groupBenchmarks,
		HELD_OUT_BENCHMARK,
		hasHeldOutSplit,
		heldOutFit,
		heldOutResidual,
		publicPrivateMeans,
		languageExtremes,
		modalityList,
		supportsBenchmark,
		wellCoveredLanguages,
		type BenchCell,
		type CompareSection,
		type LanguageStanding
	} from '$lib/compare';

	const MAX_PICKED = 4;
	const MAX_BENCHMARKS = 24;
	const MAX_TASKS = 16;
	// Project palette, theme-aware; told apart by hue and lightness.
	const COLORS = [
		'var(--tint-blue-fg)',
		'var(--tint-pink-fg)',
		'var(--tint-green-fg)',
		'var(--tint-purple-fg)'
	];

	// ── URL state ───────────────────────────────────────────────────────────
	// Accepts the repeated form (`?model=a&model=b`, what we write) and the
	// legacy comma-joined one. Split on the raw value: names can contain an
	// escaped comma (`MTEB(Multilingual, v2)`), so decode each part after.
	function readMultiParam(name: string): string[] {
		if (typeof window === 'undefined') return [];
		const url = new URL(window.location.href);
		const repeated = url.searchParams.getAll(name);
		if (repeated.length > 1) return repeated;
		const raw = url.search.startsWith('?') ? url.search.slice(1) : url.search;
		for (const pair of raw ? raw.split('&') : []) {
			const eq = pair.indexOf('=');
			const k = eq < 0 ? pair : pair.slice(0, eq);
			if (decodeURIComponent(k.replace(/\+/g, '%20')) !== name) continue;
			const value = eq < 0 ? '' : pair.slice(eq + 1);
			return value
				.split(',')
				.map((s) => decodeURIComponent(s.replace(/\+/g, '%20')).trim())
				.filter(Boolean);
		}
		return [];
	}
	// Model names never contain a comma, so an encoded one (`a%2Cb`, from old
	// share links) separates names too.
	const urlModels = readMultiParam('model')
		.flatMap((v) => v.split(','))
		.map((v) => v.trim())
		.filter(Boolean)
		.slice(0, MAX_PICKED);
	const urlBenchmarks = readMultiParam('benchmark').slice(0, MAX_BENCHMARKS);
	const urlTasks = readMultiParam('task').slice(0, MAX_TASKS);
	const urlFocus = readMultiParam('focus')[0];

	let picked = $state<string[]>(urlModels);
	// `null` = the default benchmark set / task list; a list once edited.
	let customBenchmarks = $state<string[] | null>(urlBenchmarks.length ? urlBenchmarks : null);
	let customTasks = $state<string[] | null>(urlTasks.length ? urlTasks : null);
	let focus = $state(urlFocus ?? DEFAULT_FOCUS);
	let heldOutName = $state(readMultiParam('heldout')[0] ?? HELD_OUT_BENCHMARK);
	let typesName = $state(readMultiParam('types')[0] ?? DEFAULT_FOCUS);

	$effect(() => {
		const model = picked.slice();
		const benchmark = customBenchmarks?.slice() ?? [];
		const task = customTasks?.slice() ?? [];
		const f = focus === DEFAULT_FOCUS ? null : focus;
		const heldout = heldOutName === HELD_OUT_BENCHMARK ? null : heldOutName;
		const types = typesName === DEFAULT_FOCUS ? null : typesName;
		queueMicrotask(() => updateUrl({ model, benchmark, task, focus: f, heldout, types }));
	});

	// ── Catalogs ────────────────────────────────────────────────────────────
	let allBenchmarks = $state.raw<Benchmark[]>([]);
	let allModels = $state.raw<ModelMeta[]>([]);
	$effect(() => {
		loadBenchmarks().then((list) => (allBenchmarks = list));
		loadModels().then((list) => (allModels = list));
	});
	let benchIndex = $derived(new Map(allBenchmarks.map((b) => [b.name, b])));
	let catalogIndex = $derived(new Map(allModels.map((m) => [m.name, m])));

	// ── Benchmark summaries (BT scores live here) ───────────────────────────
	let plotBenchmarks = $derived(
		(customBenchmarks ?? DEFAULT_BENCHMARKS).filter(
			(n) => allBenchmarks.length === 0 || benchIndex.has(n)
		)
	);
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- version counter below
	const summaries = new Map<string, BenchmarkSummary>();
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- version counter below
	const failed = new Set<string>();
	let summaryVersion = $state(0);
	function summaryOf(name: string): BenchmarkSummary | undefined {
		void summaryVersion;
		return summaries.get(name);
	}
	function isFailed(name: string): boolean {
		void summaryVersion;
		return failed.has(name) && !summaries.has(name);
	}
	// The Elo axis tip's "Learn more" (same dialog as the benchmark page).
	let eloExplainer = $state<ScoreExplainer>();
	// The sections' container, for the "On this page" list.
	let sectionsRoot = $state<HTMLElement>();
	const byModelCache = new WeakMap<BenchmarkSummary, Map<string, SummaryRow>>();
	function byModel(s: BenchmarkSummary): Map<string, SummaryRow> {
		let m = byModelCache.get(s);
		if (!m) {
			m = new Map(s.rows.map((r) => [rowId(r), r]));
			byModelCache.set(s, m);
		}
		return m;
	}

	// ── Models ──────────────────────────────────────────────────────────────
	// Catalog metadata, plus models that only show up in loaded summaries.
	let modelIndex = $derived.by(() => {
		void summaryVersion;
		// Local lookup in a pure derived — plain Map is correct.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const out = new Map(catalogIndex);
		for (const s of summaries.values()) {
			for (const r of s.rows) if (!out.has(r.model.name)) out.set(r.model.name, r.model);
		}
		return out;
	});
	// Seed once: the default omni models that the catalog has, else the top
	// two of the default focus benchmark. Clearing afterwards stays cleared.
	let seeded = urlModels.length > 0;
	$effect(() => {
		if (seeded || allModels.length === 0) return;
		const defaults = DEFAULT_MODELS.filter((n) => catalogIndex.has(n));
		if (defaults.length) {
			seeded = true;
			picked = defaults;
			return;
		}
		const s = summaryOf(DEFAULT_FOCUS);
		if (!s) return;
		seeded = true;
		picked = s.rows.slice(0, 2).map(rowId);
	});

	interface Pick {
		id: string;
		meta: ModelMeta | undefined;
		label: string;
		color: string;
	}
	let variantLabels = $derived.by(() => {
		void summaryVersion;
		// Local lookup in a pure derived — plain Map is correct.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const out = new Map<string, string>();
		for (const s of summaries.values()) {
			for (const r of s.rows) if (r.experiments) out.set(rowId(r), experimentLabel(r.experiments));
		}
		return out;
	});
	let picks = $derived<Pick[]>(
		picked.map((id, i) => {
			const meta = modelIndex.get(baseModelName(id));
			// The id's `::k_v` suffix is ambiguous (keys hold `_` too), so label a
			// variant from its row's experiments; the raw suffix until one loads.
			const variant = id.includes('::')
				? (variantLabels.get(id) ?? id.slice(id.indexOf('::') + 2))
				: '';
			const name = meta?.displayName ?? baseModelName(id).split('/').pop() ?? id;
			return {
				id,
				meta,
				label: variant ? `${name} (${variant})` : name,
				color: COLORS[i % COLORS.length]
			};
		})
	);
	let series = $derived<DotSeries[]>(
		picks.map((p) => ({ id: p.id, label: p.label, color: p.color }))
	);

	// Model picker over the whole catalog (base models).
	let pickerOpen = $state(false);
	let pickerQuery = $state('');
	let pickerRoot: HTMLDivElement | undefined = $state();
	let pickerCandidates = $derived.by(() => {
		const q = pickerQuery.trim().toLowerCase();
		const all = [...modelIndex.values()];
		const list = q
			? all.filter(
					(m) => m.name.toLowerCase().includes(q) || m.displayName.toLowerCase().includes(q)
				)
			: all;
		return list.slice(0, 80);
	});
	function togglePick(id: string) {
		if (picked.includes(id)) picked = picked.filter((n) => n !== id);
		else if (picked.length < MAX_PICKED) picked = [...picked, id];
	}

	// ── Across benchmarks ───────────────────────────────────────────────────
	const fmtBt = (v: number) => Math.round(v).toLocaleString();
	function zsText(zs: number): { text: string; title: string; warn: boolean; muted?: boolean } {
		if (zs === -1)
			return {
				text: '?',
				title: 'Unknown: the model doesn’t declare its training data.',
				warn: false,
				muted: true
			};
		return {
			text: `${zs}%`,
			title:
				zs === 100
					? 'Zero-shot: not trained on any of these tasks.'
					: `Zero-shot on ${zs}% of the tasks; trained on the rest, which can raise its score.`,
			warn: zs !== 100
		};
	}
	function cellSide(c: BenchCell, b: Benchmark | undefined, p: Pick) {
		if (c.kind === 'score') return zsText(c.zeroShot);
		if (c.kind === 'partial')
			return {
				text: '—',
				title: `Not evaluated on the full benchmark (${c.scored} of ${c.total} tasks)`,
				warn: false
			};
		if (c.kind === 'unsupported')
			return {
				text: '—',
				title: `Can’t encode ${modalityList(missingModalities(p.meta?.modalities, b?.modalities))}`,
				warn: false
			};
		return { text: '—', title: 'Not evaluated on this benchmark', warn: false };
	}
	let benchCells = $derived.by(() => {
		// Local lookup in a pure derived — plain Map is correct.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const out = new Map<string, BenchCell[]>();
		for (const name of plotBenchmarks) {
			const s = summaryOf(name);
			const b = benchIndex.get(name);
			if (!s || !b) continue;
			const rows = byModel(s);
			out.set(
				name,
				picks.map((p) => benchCell(s, rows.get(p.id), p.meta ? supportsBenchmark(p.meta, b) : true))
			);
		}
		return out;
	});
	let btDomain = $derived.by<[number, number]>(() => {
		let lo = Infinity;
		let hi = -Infinity;
		for (const cells of benchCells.values()) {
			for (const c of cells) {
				if (c.kind !== 'score') continue;
				lo = Math.min(lo, c.lo ?? c.bt);
				hi = Math.max(hi, c.hi ?? c.bt);
			}
		}
		if (!Number.isFinite(lo)) return [800, 1200];
		return [Math.floor((lo - 20) / 50) * 50, Math.ceil((hi + 20) / 50) * 50];
	});
	function niceTicks([lo, hi]: [number, number], target = 7): number[] {
		const raw = (hi - lo) / target;
		const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((s) => s >= raw) ?? 1000;
		const out: number[] = [];
		for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) out.push(t);
		return out;
	}
	const modalitiesOf = (name: string) => benchIndex.get(name)?.modalities;
	// One plot: modalities first, then domains and retrieval skills. The tag
	// says which kind each group is; extras are split the same way.
	const GROUP_KIND = { modality: 'Modality', domain: 'Domain', skill: 'Retrieval skill' };
	const dotGroups = (section: CompareSection): DotGroup[] =>
		groupBenchmarks(plotBenchmarks, section, modalitiesOf).map((g) => ({
			title: g.kind === 'other' ? (section === 'modality' ? 'Other' : 'Other benchmarks') : g.title,
			kind:
				g.kind === 'other' ? (section === 'modality' ? 'Modality' : undefined) : GROUP_KIND[g.kind],
			rows: g.benchmarks.map((name) => {
				const b = benchIndex.get(name);
				const cells = benchCells.get(name);
				return {
					key: name,
					label: b?.displayName ?? name,
					tag: b ? benchmarkVersion(b.name, b.displayName) : null,
					sub: b ? `${b.tasks.length} ${b.tasks.length === 1 ? 'task' : 'tasks'}` : undefined,
					href: resolve('/benchmark/[name]', { name: slug(name) }),
					loading: !cells && !isFailed(name),
					note: isFailed(name)
						? "Couldn't load this benchmark"
						: cells?.every((c) => c.kind === 'unsupported')
							? `None of these models can encode ${modalityList((b?.modalities ?? []).filter((m) => m !== 'text'))}`
							: 'Not evaluated',
					values: (cells ?? []).map((c, i) =>
						c.kind === 'score'
							? {
									v: c.bt,
									lo: c.lo,
									hi: c.hi,
									title:
										`${picks[i].label}: Elo ${fmtBt(c.bt)}` +
										(c.lo != null && c.hi != null
											? ` (95% interval ${fmtBt(c.lo)} to ${fmtBt(c.hi)})`
											: '') +
										`, rank ${c.rank} of ${c.total}`,
									short:
										fmtBt(c.bt) +
										(c.lo != null && c.hi != null ? ` (${fmtBt(c.lo)}–${fmtBt(c.hi)})` : '') +
										` · #${c.rank}/${c.total}`,
									details: [
										['Elo', fmtBt(c.bt)],
										...(c.lo != null && c.hi != null
											? [['95% interval', `${fmtBt(c.lo)}–${fmtBt(c.hi)}`] as [string, string]]
											: []),
										['Rank', `#${c.rank} of ${c.total}`]
									]
								}
							: null
					),
					side: cells?.map((c, i) => cellSide(c, b, picks[i])),
					missing: cells?.map((c, i) =>
						c.kind === 'score'
							? null
							: c.kind === 'unsupported'
								? `can’t encode ${modalityList(missingModalities(picks[i].meta?.modalities, b?.modalities))}`
								: 'not evaluated'
					),
					removable: true
				};
			})
		}));
	let benchGroups = $derived([...dotGroups('modality'), ...dotGroups('domain')]);
	function removeBenchmark(name: string) {
		customBenchmarks = plotBenchmarks.filter((n) => n !== name);
	}
	let benchPickerOpen = $state(false);
	let benchPickerQuery = $state('');
	let benchPickerRoot: HTMLDivElement | undefined = $state();
	let benchCandidates = $derived.by(() => {
		const q = benchPickerQuery.trim().toLowerCase();
		return allBenchmarks
			.filter((b) => !b.newVersion?.length)
			.filter(
				(b) => !q || b.name.toLowerCase().includes(q) || b.displayName.toLowerCase().includes(q)
			)
			.sort((a, b) => a.displayName.localeCompare(b.displayName));
	});
	function toggleBenchmark(name: string) {
		if (plotBenchmarks.includes(name)) removeBenchmark(name);
		else if (plotBenchmarks.length < MAX_BENCHMARKS) customBenchmarks = [...plotBenchmarks, name];
	}

	// ── Held-out check (public vs private tasks) ────────────────────────────
	// Benchmarks with both public and private tasks, from the task catalog.
	// Task catalog: private tasks for the public / private split, and every
	// task for the selected-tasks picker and its hover info.
	let taskCatalog = $state.raw<TaskMeta[]>([]);
	$effect(() => {
		loadTasks().then(
			(ts) => (taskCatalog = ts),
			() => {}
		);
	});
	// Loaded summaries carry the same per-task flags, and include tasks the
	// catalog may not list.
	let summaryTaskMeta = $derived.by(() => {
		void summaryVersion;
		return [...summaries.values()].flatMap((s) => s.tasksMeta);
	});
	let privateTasks = $derived(
		new Set(
			[...taskCatalog, ...summaryTaskMeta].filter((t) => t.isPublic === false).map((t) => t.name)
		)
	);
	// Current benchmarks with both kinds of task, plus the picked one if it
	// has them (an older version from a link).
	let heldOutOptions = $derived(
		allBenchmarks.filter(
			(b) => hasHeldOutSplit(b, privateTasks) && (b.name === heldOutName || !b.newVersion?.length)
		)
	);
	// The picked benchmark, or the first option when it has no private tasks
	// (or isn't in the catalog). Until the catalogs load, the pick stands.
	let heldOutShown = $derived(
		!heldOutOptions.length || heldOutOptions.some((b) => b.name === heldOutName)
			? heldOutName
			: heldOutOptions[0].name
	);
	let heldOutLabel = $derived.by(() => {
		const b = benchIndex.get(heldOutShown);
		return b ? benchmarkLabel(b.name, b.displayName) : heldOutShown;
	});
	let heldOut = $derived.by(() => {
		const s = summaryOf(heldOutShown);
		if (!s) return null;
		const privateCount = s.tasksMeta.filter((t) => t.isPublic === false).length;
		const fit = heldOutFit(s);
		const rows = byModel(s);
		const models = picks.map((p) => {
			const r = rows.get(p.id);
			const pt = r && fit ? publicPrivateMeans(r, s) : null;
			if (!pt || !fit) return null;
			const off = heldOutResidual(fit, pt);
			return { ...pt, off };
		});
		return {
			metric: benchmarkMetric(s),
			privateCount,
			total: s.tasks.length,
			fit,
			models,
			highlights: picks.flatMap((p, i) => {
				const m = models[i];
				return m ? [{ id: p.id, label: p.label, color: p.color, ...m }] : [];
			})
		};
	});

	// ── Load the summaries every section needs ──────────────────────────────
	let needed = $derived([...new Set([...plotBenchmarks, focus, heldOutShown, typesName])]);
	$effect(() => {
		const names = needed;
		untrack(() => {
			for (const name of names) {
				if (summaries.has(name) || failed.has(name)) continue;
				failed.add(name); // in flight; cleared on success
				loadSummary(name).then(
					(s) => {
						failed.delete(name);
						summaries.set(name, s);
						summaryVersion++;
					},
					() => summaryVersion++
				);
			}
		});
	});

	// ── Long context: score by context length (LongEmbed) ───────────────────
	let longTasks = $state.raw<TaskScores[] | null>(null);
	$effect(() => {
		Promise.all(LONG_CONTEXT_TASKS.map((t) => loadTaskScores(t))).then(
			(ts) => (longTasks = ts),
			() => (longTasks = [])
		);
	});
	let longContext = $derived.by(() => {
		if (!longTasks?.length) return null;
		const { lengths, curves } = contextCurves(
			longTasks,
			picks.map((p) => p.id)
		);
		return {
			lengths,
			lines: picks.flatMap((p, i) => {
				const values = curves[i];
				return values
					? [{ id: p.id, label: p.label, color: p.color, values, maxTokens: p.meta?.maxTokens }]
					: [];
			}),
			missing: picks.filter((_, i) => !curves[i]).map((p) => p.label),
			// Needle and passkey share a metric; name it only when they do.
			metric:
				new Set(longTasks.map((t) => t.task.mainScore)).size === 1
					? fmtMetric(longTasks[0].task.mainScore)
					: undefined
		};
	});

	// ── Focus benchmark: languages and task types ───────────────────────────
	let focusSummary = $derived(summaryOf(focus));
	// Pickers offer the plotted benchmarks (plus the current pick).
	const pickerOptions = (current: string) =>
		[...new Set([current, ...plotBenchmarks])]
			.map((n) => benchIndex.get(n))
			.filter((b): b is Benchmark => !!b);
	let focusOptions = $derived(pickerOptions(focus));
	let typesOptions = $derived(pickerOptions(typesName));
	let typesSummary = $derived(summaryOf(typesName));
	let perLanguage = $state.raw<BenchmarkPerLanguage | null>(null);
	$effect(() => {
		const name = focus;
		let stale = false;
		perLanguage = null;
		loadPerLanguage(name).then(
			(d) => {
				if (!stale) perLanguage = d;
			},
			() => {}
		);
		return () => {
			stale = true;
		};
	});
	let languages = $derived.by(() => {
		if (!focusSummary || !perLanguage) return null;
		const byRun = new Map(
			perLanguage.rows.map((r) => [
				rowId({ model: { name: r.modelName }, experiments: r.experiments }),
				r.scoresByLanguage
			])
		);
		const scores = picks.map((p) => byRun.get(p.id));
		// The field a model is ranked against: every base run, plus the picked
		// runs themselves (a picked variant counts once).
		const pickedIds = new Set(picked);
		const field = perLanguage.rows
			.filter(
				(r) =>
					!r.experiments ||
					Object.keys(r.experiments).length === 0 ||
					pickedIds.has(rowId({ model: { name: r.modelName }, experiments: r.experiments }))
			)
			.map((r) => r.scoresByLanguage);
		// Languages every compared model has a score for, covered by ≥ 3 tasks.
		const shared = wellCoveredLanguages(focusSummary, 3).filter((l) =>
			scores.every((s) => typeof s?.[l] === 'number')
		);
		return {
			count: shared.length,
			models: scores.map((s) => (s ? languageExtremes(s, field, shared, 5) : null))
		};
	});
	/** Mean of `row`'s scores on `tasks`, or `undefined` unless it has them all. */
	function strictTaskMean(row: SummaryRow | undefined, tasks: string[]): number | undefined {
		if (!row || tasks.length === 0) return undefined;
		let sum = 0;
		for (const t of tasks) {
			const v = row.scoresByTask[t];
			if (typeof v !== 'number') return undefined;
			sum += v;
		}
		return sum / tasks.length;
	}
	let typeGroups = $derived.by<DotGroup[]>(() => {
		const s = typesSummary;
		if (!s) return [];
		const rows = byModel(s);
		const runs = picks.map((p) => rows.get(p.id));
		return [
			{
				title: '',
				// From the tasks when the summary has no per-type results (ViDoRe
				// v3), averaging each model's task scores of the type instead.
				rows: (s.taskTypes.length ? s.taskTypes : [...taskTypesFor(s.tasksMeta)].sort()).map(
					(tt) => {
						const ofType = s.tasksMeta.filter((t) => t.type === tt).map((t) => t.name);
						const vals = runs.map((r) => r?.scoresByTaskType?.[tt] ?? strictTaskMean(r, ofType));
						const n = ofType.length;
						return {
							key: tt,
							label: humanizeType(tt),
							sub: `${n} ${n === 1 ? 'task' : 'tasks'}`,
							note: 'Not evaluated',
							values: vals.map((v, i) =>
								typeof v === 'number'
									? {
											v: v * 100,
											title: `${picks[i].label}: ${(v * 100).toFixed(1)}`,
											short: (v * 100).toFixed(1),
											details: [['Mean score', (v * 100).toFixed(1)]]
										}
									: null
							)
						};
					}
				)
			}
		];
	});
	let typeDomain = $derived.by<[number, number]>(() => {
		const vs = typeGroups.flatMap((g) => g.rows.flatMap((r) => r.values)).filter((d) => d !== null);
		if (vs.length === 0) return [0, 100];
		const lo = Math.min(...vs.map((d) => d.v));
		const hi = Math.max(...vs.map((d) => d.v));
		return [
			Math.max(0, Math.floor((lo - 3) / 10) * 10),
			Math.min(100, Math.ceil((hi + 3) / 10) * 10)
		];
	});

	// ── Selected tasks ──────────────────────────────────────────────────────
	let taskList = $derived(customTasks ?? DEFAULT_TASKS);
	// Per-task scores, fetched on demand so any task in the catalog can be
	// added, not only tasks of a loaded benchmark.
	// (`cachedHttp` dedupes a fetch still in flight when the list changes.)
	const taskScores = new SvelteMap<string, TaskScores | 'failed'>();
	$effect(() => {
		for (const t of taskList) {
			if (untrack(() => taskScores.has(t))) continue;
			loadTaskScores(t).then(
				(ts) => taskScores.set(t, ts),
				() => taskScores.set(t, 'failed')
			);
		}
	});
	interface TaskRow {
		name: string;
		meta?: TaskMeta;
		failed: boolean;
		loading: boolean;
		scores: (number | undefined)[];
		trainedOn: boolean[];
	}
	let taskRows = $derived.by<TaskRow[]>(() =>
		taskList.map((name) => {
			const ts = taskScores.get(name);
			const meta = (ts && ts !== 'failed' ? ts.task : undefined) ?? taskCatalogByName.get(name);
			if (!ts || ts === 'failed')
				return {
					name,
					meta,
					failed: ts === 'failed',
					loading: !ts,
					scores: picks.map(() => undefined),
					trainedOn: picks.map(() => false)
				};
			const rows = new Map(ts.rows.map((r) => [rowId(r), r]));
			const runs = picks.map((p) => rows.get(p.id));
			return {
				name,
				meta,
				failed: false,
				loading: false,
				scores: runs.map((r) => r?.score ?? undefined),
				// The task endpoint flags exact training-set matches only; loaded
				// benchmark summaries also count related datasets (as their tables
				// and the zero-shot column do), so either one marks the cell.
				trainedOn: runs.map(
					(r, i) => r?.trainedOn === true || benchmarkTrainedOn(name, picks[i].id)
				)
			};
		})
	);
	function benchmarkTrainedOn(task: string, id: string): boolean {
		void summaryVersion;
		for (const s of summaries.values()) {
			if (!s.tasks.includes(task)) continue;
			if (byModel(s).get(id)?.trainedOnTasks?.includes(task)) return true;
		}
		return false;
	}
	let taskCatalogByName = $derived(
		new Map([...summaryTaskMeta, ...taskCatalog].map((t) => [t.name, t]))
	);
	let taskPickerOpen = $state(false);
	let taskPickerQuery = $state('');
	let taskPickerRoot: HTMLDivElement | undefined = $state();
	let taskCandidates = $derived.by(() => {
		const q = taskPickerQuery.trim().toLowerCase();
		const all = new Map([...summaryTaskMeta, ...taskCatalog].map((t) => [t.name, t]));
		return [...all.values()]
			.filter(
				(t) =>
					!q || t.name.toLowerCase().includes(q) || humanizeType(t.type).toLowerCase().includes(q)
			)
			.sort((a, b) => a.name.localeCompare(b.name))
			.slice(0, 120);
	});
	type TaskTip = {
		showFor: (t: HTMLElement, name: string, meta?: TaskMeta) => void;
		hide: () => void;
	};
	let taskTip = $state<TaskTip | undefined>(undefined);
	function toggleTask(name: string) {
		const list = taskList;
		if (list.includes(name)) customTasks = list.filter((n) => n !== name);
		else if (list.length < MAX_TASKS) customTasks = [...list, name];
	}

	// ── Popovers ────────────────────────────────────────────────────────────
	function onDocClick(e: MouseEvent) {
		const t = e.target as Node;
		if (pickerOpen && pickerRoot && !pickerRoot.contains(t)) pickerOpen = false;
		if (benchPickerOpen && benchPickerRoot && !benchPickerRoot.contains(t)) benchPickerOpen = false;
		if (taskPickerOpen && taskPickerRoot && !taskPickerRoot.contains(t)) taskPickerOpen = false;
	}
	function onKey(e: KeyboardEvent) {
		if (e.key !== 'Escape') return;
		pickerOpen = benchPickerOpen = taskPickerOpen = false;
	}

	type OpennessTip = {
		showFor: (t: HTMLElement, model: ModelMeta) => void;
		hide: () => void;
	};
	let opennessTip = $state<OpennessTip | undefined>(undefined);

	const ALL_MODALITIES = ['text', 'image', 'audio', 'video'] as const;
	let cols = $derived(`minmax(160px, 1.2fr) repeat(${picks.length}, minmax(100px, 1fr))`);
	let loading = $derived(allModels.length === 0);
</script>

<ShareMeta
	title="Compare models"
	description="Compare up to four embedding models across MTEB: Elo ratings with intervals across modalities and domains, zero-shot share, languages, task types and selected tasks."
/>

<svelte:window onclick={onDocClick} onkeydown={onKey} />

<!-- Header row of the ARIA tables below. Rows are `display: contents`
     wrappers, so the cells still sit in the parent grid. -->
{#snippet modelHead(label: string, actions = false)}
	<div class="trow" role="row">
		<div class="ch corner" role="columnheader">{label}</div>
		{#each picks as p (p.id)}
			<div class="ch" role="columnheader" style:--c={p.color}>
				<span class="dot" aria-hidden="true"></span>
				<span class="ch-name" title={p.id}>{p.label}</span>
			</div>
		{/each}
		{#if actions}<div class="ch" role="columnheader"><span class="sr-only">Remove</span></div>{/if}
	</div>
{/snippet}

{#snippet detailRow(label: string, value: (p: Pick) => string)}
	<div class="trow" role="row">
		<div class="rl" role="rowheader">{label}</div>
		{#each picks as p (p.id)}<div class="rv" role="cell">{value(p)}</div>{/each}
	</div>
{/snippet}

{#snippet langRow(st: LanguageStanding, p: Pick)}
	<span
		class="lang"
		title="{p.label} on {st.language}: {(st.score * 100).toFixed(
			1
		)} (#{st.rank} of {st.total} models; median model {((st.score - st.vsMedian) * 100).toFixed(
			1
		)})"
	>
		<span class="lang-name">{st.language}</span>
		<span class="lang-rank" style:--c={p.color}>#{st.rank} <span>of {st.total}</span></span>
		<b class:neg={st.vsMedian < 0}
			>{(st.vsMedian >= 0 ? '+' : '−') + Math.abs(st.vsMedian * 100).toFixed(1)}</b
		>
	</span>
{/snippet}

{#snippet benchControls()}
	<div class="section-controls" bind:this={benchPickerRoot}>
		{#if customBenchmarks}
			<button type="button" class="link-btn" onclick={() => (customBenchmarks = null)}>Reset</button
			>
		{/if}
		<button
			type="button"
			class="add-btn"
			onclick={() => (benchPickerOpen = !benchPickerOpen)}
			aria-expanded={benchPickerOpen}>+ Add benchmark</button
		>
		{#if benchPickerOpen}
			<div class="picker-panel panel right" role="dialog" aria-label="Pick benchmark">
				<input
					type="search"
					class="picker-search input-text"
					placeholder="Search benchmarks…"
					bind:value={benchPickerQuery}
				/>
				<div class="picker-list">
					{#each benchCandidates as b (b.name)}
						{@const isOn = plotBenchmarks.includes(b.name)}
						<button
							type="button"
							class="picker-row"
							class:on={isOn}
							onclick={() => toggleBenchmark(b.name)}
						>
							<span class="picker-name"
								>{b.displayName}{#if benchmarkVersion(b.name, b.displayName)}<span
										class="bench-version">{benchmarkVersion(b.name, b.displayName)}</span
									>{/if}</span
							>
							<span class="picker-score">{b.tasks.length} tasks</span>
							<span class="picker-check">{isOn ? '✓' : ''}</span>
						</button>
					{/each}
					{#if benchCandidates.length === 0}
						<p class="picker-empty">No matches.</p>
					{/if}
				</div>
			</div>
		{/if}
	</div>
{/snippet}

{#snippet legend()}
	<div class="legend">
		{#each picks as p (p.id)}
			<span class="legend-item" style:--c={p.color}><span class="dot"></span>{p.label}</span>
		{/each}
	</div>
{/snippet}

<main id="main-content" tabindex="-1" class="page">
	<header class="head">
		<h1>Compare models</h1>
		<p class="lead">Up to four models across MTEB. Change anything; the link keeps it.</p>
	</header>

	<section class="picker-bar">
		<div class="picks">
			{#each picks as p (p.id)}
				<span class="pick-chip" style:--c={p.color}>
					<span class="dot"></span>
					<span class="pick-name" title={p.id}>{p.label}</span>
					<button
						type="button"
						class="pick-x"
						onclick={() => togglePick(p.id)}
						aria-label="Remove {p.label} from the comparison">×</button
					>
				</span>
			{/each}
			{#if picked.length < MAX_PICKED}
				<div class="picker" bind:this={pickerRoot}>
					<button
						type="button"
						class="add-btn"
						onclick={() => (pickerOpen = !pickerOpen)}
						aria-expanded={pickerOpen}>+ Add model</button
					>
					{#if pickerOpen}
						<div class="picker-panel panel" role="dialog" aria-label="Pick model">
							<input
								type="search"
								class="picker-search input-text"
								placeholder="Search models…"
								bind:value={pickerQuery}
							/>
							<div class="picker-list">
								{#each pickerCandidates as m (m.name)}
									{@const isOn = picked.includes(m.name)}
									<button
										type="button"
										class="picker-row"
										class:on={isOn}
										disabled={!isOn && picked.length >= MAX_PICKED}
										onclick={() => togglePick(m.name)}
									>
										<span class="picker-name">{m.name}</span>
										<span class="picker-mods">
											{#each sortModalities(m.modalities ?? ['text']) as mod (mod)}
												<ModalityIcon modality={mod} size={13} />
											{/each}
										</span>
										<span class="picker-check">{isOn ? '✓' : ''}</span>
									</button>
								{/each}
								{#if pickerCandidates.length === 0}
									<p class="picker-empty">No matches.</p>
								{/if}
							</div>
						</div>
					{/if}
				</div>
			{/if}
		</div>
		<div class="meta">
			<span>{picked.length} / {MAX_PICKED}</span>
			{#if picked.length > 0}
				<button type="button" class="clear-all" onclick={() => (picked = [])}>Clear</button>
			{/if}
		</div>
	</section>

	{#if loading}
		<p class="loading" role="status">Loading…</p>
	{:else if picks.length === 0}
		<section class="cmp-section empty">
			<h2>Pick at least one model to compare.</h2>
			<p>Use “+ Add model” above. You can compare up to four at a time.</p>
		</section>
	{:else}
		<!-- Sections + an "On this page" column on wide screens (mteb docs style). -->
		<div class="cmp-layout">
			<div class="cmp-main" bind:this={sectionsRoot}>
				<!-- Specs, compact; the full table is at the bottom. -->
				<section class="specs" style:--n={picks.length} aria-label="Compared models">
					{#each picks as p (p.id)}
						{@const m = p.meta}
						<!-- Same card shape as the overview pages: surface card + accent rail
						     in the model's series colour. -->
						<article class="spec accent-rail" style:--card-accent={p.color}>
							<a
								class="spec-title"
								href={resolve('/models/[...name=modelName]', {
									name: modelPath(baseModelName(p.id))
								})}
							>
								<span class="spec-org">{m?.org ?? ''}</span>
								<span class="spec-name">{p.label}</span>
							</a>
							<dl class="spec-stats">
								<div>
									<dt>Parameters</dt>
									<dd>{fmtParamsCompact(m?.totalParamsB, ' ')}</dd>
								</div>
								<div>
									<dt>Dimension</dt>
									<dd>{m?.embeddingDim ? m.embeddingDim.toLocaleString() : '—'}</dd>
								</div>
								<div>
									<dt>Max tokens</dt>
									<dd>{m?.maxTokens ? m.maxTokens.toLocaleString() : '—'}</dd>
								</div>
								<div>
									<dt>Released</dt>
									<dd>{m?.releaseDate ? m.releaseDate.slice(0, 7) : '—'}</dd>
								</div>
								<div>
									<dt>License</dt>
									<dd title={m?.license ?? undefined}>{m?.license ?? '—'}</dd>
								</div>
								{#if m && opennessScore(m) !== null}
									<div>
										<dt>Openness</dt>
										<dd>
											<!-- Hover or focus shows the per-dimension breakdown; the meter's
											     own `role="img"` label names the dimensions. -->
											<button
												type="button"
												class="openness-trigger"
												onpointerenter={(e) => opennessTip?.showFor(e.currentTarget, m)}
												onpointerleave={() => opennessTip?.hide()}
												onfocus={(e) => opennessTip?.showFor(e.currentTarget, m)}
												onblur={() => opennessTip?.hide()}
												onkeydown={(e) => e.key === 'Escape' && opennessTip?.hide()}
											>
												<OpennessMeter model={m} compact />
											</button>
										</dd>
									</div>
								{/if}
							</dl>
							<span class="mods">
								{#each sortModalities(m?.modalities ?? ['text']) as mod (mod)}
									<span class="badge modality-tint" data-modality={mod}>
										<ModalityIcon modality={mod} size={12} /><span>{mod}</span>
									</span>
								{/each}
							</span>
						</article>
					{/each}
				</section>

				<section class="cmp-section">
					<div class="section-head-row">
						<h2 id="across-benchmarks" data-toc>Across benchmarks</h2>
						{@render benchControls()}
					</div>
					<p class="cmp-sub">Elo per benchmark with its 95% interval.</p>
					{@render legend()}
					<DotRows
						{series}
						groups={benchGroups}
						domain={btDomain}
						ticks={niceTicks(btDomain)}
						format={fmtBt}
						axisLabel="Elo"
						axisInfo={scoreInfo('btScore')}
						onAxisLearnMore={() => eloExplainer?.open()}
						valueLabel="Elo (95% interval) · rank"
						sideTitle="Zero-shot"
						sideInfo="Share of the benchmark's tasks the model was not trained on. 100% means fully zero-shot. ?: the model doesn't declare its training data. —: no score."
						onRemove={removeBenchmark}
						ariaLabel="Elo per benchmark for each compared model"
					/>
				</section>

				{#if heldOutOptions.length}
					<section class="cmp-section">
						<div class="section-head-row">
							<h2 id="public-private" data-toc>Public vs. private tasks</h2>
							<label class="focus-select">
								<span class="sr-only">Benchmark with held-out tasks</span>
								<select
									class="score-picker"
									value={heldOutShown}
									onchange={(e) => (heldOutName = e.currentTarget.value)}
								>
									{#each heldOutOptions as b (b.name)}
										<option value={b.name}>{benchmarkLabel(b.name, b.displayName)}</option>
									{/each}
								</select>
							</label>
						</div>
						{#if !heldOut}
							<p class="cmp-sub">Loading…</p>
						{:else if !heldOut.fit}
							<p class="cmp-sub">
								Too few models with scores on both the public and the private tasks.
							</p>
						{:else}
							<p class="cmp-sub">
								Every other model in grey. Above the line: better on public tasks than the private
								score predicts, which can point to training on public data.
							</p>
							<div class="held-out-row">
								<HeldOutScatter
									fit={heldOut.fit}
									highlights={heldOut.highlights}
									metric={heldOut.metric}
									ariaLabel="Public vs. held-out score on {heldOutLabel}, every model"
								/>
								<ul class="held-out-list">
									{#each picks as p, i (p.id)}
										{@const v = heldOut.models[i]}
										<li style:--c={p.color}>
											<span class="col-head"><span class="dot"></span>{p.label}</span>
											{#if v}
												<span
													class="off"
													title="Public-task score (0–100) minus what the line predicts from the private-task score"
												>
													{(v.off >= 0 ? '+' : '−') + Math.abs(v.off).toFixed(1)}
													<span>points from the line</span>
												</span>
											{:else}
												<span class="muted">Not evaluated</span>
											{/if}
										</li>
									{/each}
								</ul>
							</div>
						{/if}
					</section>
				{/if}

				<section class="cmp-section">
					<div class="section-head-row">
						<h2 id="languages" data-toc>Languages</h2>
						<label class="focus-select">
							<span class="sr-only">Benchmark for languages</span>
							<select class="score-picker" bind:value={focus}>
								{#each focusOptions as b (b.name)}
									<option value={b.name}>{benchmarkLabel(b.name, b.displayName)}</option>
								{/each}
							</select>
						</label>
					</div>
					{#if !languages}
						<p class="cmp-sub">Loading…</p>
					{:else if languages.count < 4}
						<p class="cmp-sub">Too few languages with scores for every model.</p>
					{:else}
						<p class="cmp-sub">Relative performance per language.</p>
						<div class="cols" style:--n={picks.length}>
							{#each picks as p, i (p.id)}
								{@const x = languages.models[i]}
								<div class="col">
									<span class="col-head" style:--c={p.color}
										><span class="dot"></span>{p.label}</span
									>
									{#if x}
										<span class="eyebrow">Relatively strongest</span>
										{#each x.strongest as st (st.language)}
											{@render langRow(st, p)}
										{/each}
										<span class="eyebrow">Relatively weakest</span>
										{#each x.weakest as st (st.language)}
											{@render langRow(st, p)}
										{/each}
									{:else}
										<span class="muted">Not evaluated.</span>
									{/if}
								</div>
							{/each}
						</div>
					{/if}
				</section>

				<!-- Two smaller charts side by side; they stack on narrow screens. -->
				<div class="pair">
					<section class="cmp-section">
						<div class="section-head-row">
							<h2 id="task-types" data-toc>Task types</h2>
							<label class="focus-select">
								<span class="sr-only">Benchmark for task types</span>
								<select class="score-picker" bind:value={typesName}>
									{#each typesOptions as b (b.name)}
										<option value={b.name}>{benchmarkLabel(b.name, b.displayName)}</option>
									{/each}
								</select>
							</label>
						</div>
						<p class="cmp-sub">Mean score per task type.</p>
						{@render legend()}
						<div class="chart-box">
							{#if !typesSummary}
								<p class="cmp-sub">Loading…</p>
							{:else if typeGroups[0].rows.length >= 3}
								<!-- A radar needs three spokes; fewer task types fall back to dot rows. -->
								<RadarChart
									axes={typeGroups[0].rows.map((r) => ({ key: r.key, label: r.label }))}
									series={picks.map((p, i) => ({
										id: p.id,
										label: p.label,
										color: p.color,
										values: typeGroups[0].rows.map((r) => r.values[i]?.v ?? null)
									}))}
									domain={typeDomain}
									rings={niceTicks(typeDomain, 4).filter((t) => t > typeDomain[0])}
									size={420}
									ariaLabel="Mean score per task type for each compared model"
								/>
							{:else}
								<DotRows
									{series}
									groups={typeGroups}
									domain={typeDomain}
									ticks={niceTicks(typeDomain, 6)}
									format={(v) => String(v)}
									axisLabel="Mean score"
									valueLabel="Mean score"
									ariaLabel="Mean score per task type for each compared model"
								/>
							{/if}
						</div>
					</section>
					{#if longContext && longContext.lengths.length}
						<section class="cmp-section">
							<!-- Same head-row height as Task types (which has a picker), so the charts line up. -->
							<div class="section-head-row">
								<h2 id="long-context" data-toc>Long-context retrieval</h2>
							</div>
							<p class="cmp-sub">
								Needle and passkey retrieval from
								<a href={resolve('/benchmark/[name]', { name: slug('LongEmbed') })}>LongEmbed</a> by document
								length. ★: max tokens.
							</p>
							{@render legend()}
							<div class="chart-box">
								{#if longContext.lines.length}
									<ContextLengthChart
										lengths={longContext.lengths}
										lines={longContext.lines}
										metric={longContext.metric}
										height={380}
										ariaLabel="Score by context length for each compared model"
									/>
								{/if}
							</div>
							{#if longContext.missing.length}
								<p class="cmp-sub muted">Not evaluated: {longContext.missing.join(', ')}.</p>
							{/if}
						</section>
					{/if}
				</div>

				<section class="cmp-section">
					<div class="section-head-row">
						<h2 id="selected-tasks" data-toc>Selected tasks</h2>
						<div class="section-controls" bind:this={taskPickerRoot}>
							{#if customTasks}
								<button type="button" class="link-btn" onclick={() => (customTasks = null)}
									>Reset</button
								>
							{/if}
							{#if taskList.length < MAX_TASKS}
								<button
									type="button"
									class="add-btn"
									onclick={() => (taskPickerOpen = !taskPickerOpen)}
									aria-expanded={taskPickerOpen}>+ Add task</button
								>
							{/if}
							{#if taskPickerOpen}
								<div class="picker-panel panel right" role="dialog" aria-label="Pick task">
									<input
										type="search"
										class="picker-search input-text"
										placeholder="Search tasks…"
										bind:value={taskPickerQuery}
									/>
									<div class="picker-list">
										{#each taskCandidates as t (t.name)}
											{@const isOn = taskList.includes(t.name)}
											<button
												type="button"
												class="picker-row"
												class:on={isOn}
												aria-pressed={isOn}
												onclick={() => toggleTask(t.name)}
											>
												<span class="picker-name">{t.name}</span>
												<span class="picker-score">{humanizeType(t.type)}</span>
												<span class="picker-check">{isOn ? '✓' : ''}</span>
											</button>
										{/each}
										{#if taskCandidates.length === 0}
											<p class="picker-empty">No matches.</p>
										{/if}
									</div>
								</div>
							{/if}
						</div>
					</div>
					<p class="cmp-sub">Main score per task. ⚠: trained on that task.</p>
					{#if taskRows.length}
						<div
							class="cmp-grid"
							role="table"
							aria-label="Main score per selected task"
							style:grid-template-columns={`${cols} 22px`}
						>
							{@render modelHead('Task', true)}
							{#each taskRows as t (t.name)}
								{@const known = t.scores.filter((v): v is number => v !== undefined)}
								{@const best = known.length ? Math.max(...known) : null}
								<div class="trow task-row" role="row">
									<div class="rl" role="rowheader">
										<a
											class="task-link"
											href={resolve('/tasks/[name]', { name: slug(t.name) })}
											onpointerenter={(e) => taskTip?.showFor(e.currentTarget, t.name, t.meta)}
											onpointerleave={() => taskTip?.hide()}
											onfocus={(e) => taskTip?.showFor(e.currentTarget, t.name, t.meta)}
											onblur={() => taskTip?.hide()}>{t.name}</a
										>
										{#if t.meta?.type}<span class="rl-sub">{humanizeType(t.meta.type)}</span>{/if}
									</div>
									{#each t.scores as v, i (picks[i].id)}
										<div
											class="rv"
											role="cell"
											class:winner={v !== undefined && v === best && picks.length > 1}
											class:muted={t.loading || t.failed}
										>
											{#if t.loading}…{:else if t.failed && i === 0}Couldn't load{:else}{v !==
												undefined
													? (v * 100).toFixed(1)
													: '—'}{/if}
											{#if t.trainedOn[i]}
												<span class="trained" title="{picks[i].label} was trained on this task"
													><span aria-hidden="true">⚠</span><span class="sr-only"
														>(trained on this task)</span
													></span
												>
											{/if}
										</div>
									{/each}
									<div class="rv" role="cell">
										<button
											type="button"
											class="row-x"
											onclick={() => toggleTask(t.name)}
											aria-label="Remove {t.name}"
											title="Remove {t.name}">×</button
										>
									</div>
								</div>
							{/each}
						</div>
					{:else}
						<p class="cmp-sub muted">No tasks selected.</p>
					{/if}
				</section>

				<section class="cmp-section">
					<h2 id="model-details" data-toc>Model details</h2>
					<div
						class="cmp-grid center"
						role="table"
						aria-label="Model details"
						style:grid-template-columns={cols}
					>
						{@render modelHead('')}
						{@render detailRow('Total parameters', (p) =>
							fmtParamsCompact(p.meta?.totalParamsB, ' ')
						)}
						{@render detailRow('Active parameters', (p) =>
							fmtParamsCompact(p.meta?.activeParamsB, ' ')
						)}
						{@render detailRow('Embedding dimension', (p) =>
							p.meta?.embeddingDim ? p.meta.embeddingDim.toLocaleString() : '—'
						)}
						{@render detailRow('Max tokens', (p) =>
							p.meta?.maxTokens ? p.meta.maxTokens.toLocaleString() : '—'
						)}
						{@render detailRow('Release date', (p) => p.meta?.releaseDate ?? '—')}
						{@render detailRow('License', (p) => p.meta?.license ?? '—')}
						<div class="trow" role="row">
							<div class="rl" role="rowheader">Modalities</div>
							{#each picks as p (p.id)}
								{@const mods = p.meta?.modalities ?? ['text']}
								<div class="rv" role="cell">
									<span class="sr-only">{modalityList(mods)}</span>
									{#each ALL_MODALITIES as mod (mod)}
										{@const on = mods.includes(mod)}
										<span
											class="mod-chip"
											class:off={!on}
											aria-hidden="true"
											title={on ? mod : `${mod}: not supported`}
											><ModalityIcon modality={mod} size={16} /></span
										>
									{/each}
								</div>
							{/each}
						</div>
						{@render detailRow('Languages', (p) => {
							const n = p.meta?.languages?.length ?? 0;
							return n > 1 ? `${n} languages` : n === 1 ? (p.meta?.languages?.[0] ?? '—') : '—';
						})}
						{#if picks.some((p) => p.meta && opennessScore(p.meta) !== null)}
							{#each OPENNESS_DIMENSIONS as dim, di (dim.id)}
								<div class="trow" role="row">
									<div class="rl" role="rowheader">{dim.label}</div>
									{#each picks as p (p.id)}
										{@const known = !!p.meta && opennessScore(p.meta) !== null}
										{@const open = known && p.meta ? opennessDimensions(p.meta)[di].open : false}
										<div class="rv mark" role="cell" class:on={open}>
											{#if !known}<span class="muted">—</span>{:else if open}<Check
													size={15}
													aria-hidden="true"
												/><span class="sr-only">yes</span>{:else}<X
													size={15}
													aria-hidden="true"
												/><span class="sr-only">no</span>{/if}
										</div>
									{/each}
								</div>
							{/each}
						{/if}
					</div>
				</section>
			</div>
			<aside class="cmp-toc"><OnThisPage root={sectionsRoot} /></aside>
		</div>
	{/if}
</main>

<ScoreExplainer bind:this={eloExplainer} scoreKey="btScore" scoreOptions={['btScore']} />

<OpennessHoverPortal bind:this={opennessTip} />
<TaskHoverPortal bind:this={taskTip} />
<ScrollToTopButton />
<ShareUrlButton />

<style>
	.page {
		padding-top: 24px;
	}
	/* "On this page" only where there's room beside the charts. */
	.cmp-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
	.cmp-main {
		min-width: 0;
	}
	.cmp-toc {
		display: none;
	}
	@media (min-width: 1200px) {
		.cmp-layout {
			grid-template-columns: minmax(0, 1fr) 200px;
			gap: 32px;
		}
		.cmp-toc {
			display: block;
		}
	}
	/* Section links land below the sticky site header. */
	.cmp-main :global(h2[data-toc]) {
		scroll-margin-top: calc(var(--header-offset, 56px) + 16px);
	}
	.head {
		margin-bottom: 14px;
	}
	.head h1 {
		margin: 0 0 4px;
		font-size: 26px;
		font-weight: 700;
		letter-spacing: -0.01em;
		color: var(--ink-strong);
	}
	.lead {
		margin: 0;
		color: var(--text-muted);
		font-size: 14px;
	}
	.loading,
	.muted {
		color: var(--text-muted);
	}
	.dot {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--c);
		flex-shrink: 0;
	}

	/* Model chips ------------------------------------------------------------ */
	.picker-bar {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 4px 0 14px;
	}
	.picks {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
		flex: 1;
		min-width: 0;
	}
	.pick-chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 6px 4px 10px;
		background: var(--surface);
		border: 1.5px solid var(--c);
		border-radius: 999px;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--text);
	}
	.pick-name {
		max-width: 240px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.pick-x {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 18px;
		height: 18px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: var(--surface-muted);
		color: var(--text-muted);
		font-size: 14px;
		line-height: 1;
		cursor: pointer;
	}
	.pick-x:hover {
		background: var(--c);
		color: var(--surface);
	}
	.picker,
	.section-controls {
		position: relative;
	}
	.add-btn {
		padding: 4px 12px;
		border: 1px dashed var(--border-strong);
		border-radius: 999px;
		background: none;
		font: inherit;
		font-size: 12.5px;
		color: var(--text-muted);
		cursor: pointer;
	}
	.add-btn:hover {
		border-color: var(--primary);
		color: var(--primary-strong);
	}
	.picker-panel {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		z-index: 20;
		width: min(440px, calc(100dvw - 24px));
		padding: 8px;
		box-shadow: 0 8px 28px rgb(0 0 0 / 0.14);
	}
	.picker-panel.right {
		left: auto;
		right: 0;
	}
	.picker-search {
		width: 100%;
		margin-bottom: 6px;
	}
	.picker-list {
		max-height: 340px;
		overflow-y: auto;
	}
	.picker-row {
		display: grid;
		grid-template-columns: 1fr auto 16px;
		gap: 10px;
		align-items: center;
		width: 100%;
		padding: 6px 8px;
		border: none;
		border-radius: 6px;
		background: none;
		font: inherit;
		font-size: 13px;
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}
	.picker-row:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}
	.picker-row:hover:not(:disabled) {
		background: var(--surface-muted);
	}
	.picker-row.on {
		font-weight: 600;
		color: var(--primary-strong);
	}
	.picker-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.picker-mods {
		display: inline-flex;
		gap: 4px;
		color: var(--text-subtle);
	}
	.picker-score {
		font-size: 12px;
		color: var(--text-subtle);
	}
	.picker-empty {
		margin: 8px;
		color: var(--text-muted);
		font-size: 13px;
	}
	.meta {
		display: flex;
		align-items: center;
		gap: 12px;
		font-size: 12.5px;
		color: var(--text-subtle);
	}
	.clear-all,
	.link-btn {
		padding: 0;
		border: none;
		background: none;
		font: inherit;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--primary-strong);
		cursor: pointer;
	}

	/* Spec cards ------------------------------------------------------------- */
	.specs {
		display: grid;
		grid-template-columns: repeat(var(--n), minmax(0, 1fr));
		gap: 12px;
		margin-bottom: 8px;
	}
	.spec {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px 16px 14px 18px;
		border: 1px solid var(--border-strong);
		border-radius: 12px;
		background: var(--surface);
		box-shadow: 0 1px 2px rgb(var(--shadow-tint) / 0.05);
		overflow: clip;
	}
	.spec-title {
		display: flex;
		flex-direction: column;
		color: inherit;
		text-decoration: none;
	}
	.spec-title:hover .spec-name {
		color: var(--primary-strong);
		text-decoration: underline;
	}
	.spec-org {
		font-size: 12px;
		color: var(--text-muted);
	}
	.spec-name {
		font-size: 15px;
		font-weight: 700;
		color: var(--ink-strong);
	}
	.spec-stats {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
		gap: 8px 12px;
		margin: 0;
	}
	.spec-stats div {
		min-width: 0;
	}
	/* Same label style as the overview cards' `.card-stats`, in the muted
	   (AA-contrast) grey. */
	.spec-stats dt {
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--text-muted);
	}
	.spec-stats dd {
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-strong);
		font-variant-numeric: tabular-nums;
	}
	.openness-trigger {
		display: inline-flex;
		padding: 2px 0;
		border: none;
		background: none;
	}
	.openness-trigger:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
		border-radius: 3px;
	}
	.mods {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-top: auto;
	}

	/* Sections --------------------------------------------------------------- */
	.cmp-section {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 22px 0 6px;
		border-top: 1px solid var(--border);
		margin-top: 16px;
	}
	.cmp-section h2 {
		margin: 0;
		font-size: 18px;
		font-weight: 700;
		color: var(--ink-strong);
	}
	.cmp-sub {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--text-muted);
		max-width: 920px;
	}
	.section-head-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
	}
	.section-controls {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
	}
	.legend-item,
	.col-head {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--text);
	}

	/* Language columns ----------------------------------------- */
	.cols {
		display: grid;
		grid-template-columns: repeat(var(--n), minmax(0, 1fr));
		gap: 24px;
	}
	.col {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}
	.col-head {
		padding-bottom: 4px;
	}
	.eyebrow {
		margin-top: 8px;
		font-size: 10.5px;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--text-subtle);
	}
	.lang {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto 44px;
		gap: 10px;
		align-items: baseline;
		padding: 3px 0;
		font-size: 12.5px;
		color: var(--text);
		font-variant-numeric: tabular-nums;
	}
	.lang-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.lang-rank {
		font-weight: 700;
		color: var(--c);
	}
	.lang-rank span {
		font-weight: 400;
		color: var(--text-muted);
	}
	.lang b {
		text-align: right;
		font-weight: 600;
		color: var(--ink-strong);
	}
	.lang b.neg {
		color: var(--text-muted);
	}

	/* Task types + long context, side by side ------------------------------ */
	.pair {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0 40px;
		align-items: start;
	}
	/* Both charts get the same box and sit centered in it, so they line up. */
	.chart-box {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 420px;
	}
	.chart-box > :global(.dot-rows) {
		width: 100%;
	}
	.pair .section-head-row {
		min-height: 34px;
	}
	.cmp-sub a {
		color: var(--primary-strong);
	}
	@media (max-width: 1000px) {
		.pair {
			grid-template-columns: minmax(0, 1fr);
		}
	}

	/* Held-out check ------------------------------------------------------- */
	/* The chart sizes to its column, so the list stays beside it; it only
	   moves below the chart on phones. */
	.held-out-row {
		display: grid;
		grid-template-columns: minmax(0, 760px) minmax(160px, 220px);
		align-items: start;
		gap: 16px 32px;
	}
	@media (max-width: 640px) {
		.held-out-row {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.held-out-list {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
		overflow-wrap: anywhere;
		margin: 8px 0 0;
		padding: 0;
		list-style: none;
	}
	.held-out-list li {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.off {
		font-size: 18px;
		font-weight: 700;
		color: var(--ink-strong);
		font-variant-numeric: tabular-nums;
	}
	.off span {
		display: block;
		font-size: 12px;
		font-weight: 400;
		color: var(--text-muted);
	}

	/* Tables ----------------------------------------------------------------- */
	.cmp-grid {
		display: grid;
		align-items: stretch;
	}
	.ch {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 8px 10px;
		border-bottom: 1px solid var(--border-strong);
		font-size: 12.5px;
		font-weight: 600;
		color: var(--text);
		min-width: 0;
	}
	.ch-name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.rl {
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 1px;
		padding: 7px 10px;
		border-bottom: 1px solid var(--border);
		font-size: 13px;
		color: var(--text-muted);
		min-width: 0;
	}
	.rl-sub {
		font-size: 11.5px;
		color: var(--text-subtle);
	}
	.task-link {
		font-weight: 600;
		color: var(--ink-strong);
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.task-link:hover {
		color: var(--primary-strong);
		text-decoration: underline;
	}
	.rv {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 7px 10px;
		border-bottom: 1px solid var(--border);
		font-size: 13px;
		color: var(--ink-strong);
		font-variant-numeric: tabular-nums;
	}
	.rv.winner {
		font-weight: 700;
	}
	.trained {
		color: var(--tint-amber-fg);
		font-size: 12px;
	}
	.row-x {
		align-self: center;
		width: 20px;
		height: 20px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: none;
		color: var(--text-subtle);
		font-size: 15px;
		cursor: pointer;
	}
	.row-x:hover {
		background: var(--surface-muted);
		color: var(--text);
	}
	.trow {
		display: contents;
	}
	/* Hidden until its row is hovered or it has focus; always on touch screens. */
	.task-row:not(:hover) .row-x:not(:focus-visible) {
		opacity: 0;
	}
	@media (hover: none) {
		.task-row:not(:hover) .row-x:not(:focus-visible) {
			opacity: 1;
		}
	}
	.rv.mark {
		color: var(--text-subtle);
	}
	.rv.mark.on {
		color: var(--tint-green-fg);
	}
	.mod-chip {
		display: inline-flex;
		color: var(--text);
	}
	.mod-chip.off {
		opacity: 0.25;
	}
	.empty {
		text-align: center;
		color: var(--text-muted);
	}

	@media (max-width: 860px) {
		.specs,
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
		.cmp-grid {
			overflow-x: auto;
		}
	}
</style>
