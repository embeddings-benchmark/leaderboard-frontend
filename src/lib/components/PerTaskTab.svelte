<script lang="ts">
	import type { ScoreKey } from '$lib/score';
	import type { BenchmarkSummary, SummaryRow, TaskMeta } from '$lib/types';
	import { pinnedModels } from '$lib/stores/pinned.svelte';
	import { clampTooltipX, isBoundaryCross } from '$lib/cell-hover';
	import { stickyHead } from '$lib/actions/sticky-head';
	import { stickyHScroll } from '$lib/actions/sticky-hscroll';
	import { bestWorstPerColumn, floatPinnedToTop, heat, rowId } from '$lib/format';
	import { createSortState } from '$lib/stores/sort.svelte';
	import { safeIdle } from '$lib/idle';
	import TaskHoverPortal from './TaskHoverPortal.svelte';
	import ModelCellName from './ModelCellName.svelte';
	import ModelHoverPortal from './ModelHoverPortal.svelte';
	import SortHeader from './SortHeader.svelte';
	import PinButton from './PinButton.svelte';
	import InfoDot from './InfoDot.svelte';

	type Tip = {
		showFor: (t: HTMLElement, row: SummaryRow, requiredModalities?: string[]) => void;
		hide: () => void;
	};
	let tipPortal = $state<Tip | undefined>(undefined);

	function onCellEnter(e: PointerEvent | FocusEvent, row: SummaryRow) {
		if (!isBoundaryCross(e)) return;
		tipPortal?.showFor(e.currentTarget as HTMLElement, row, benchmarkModalities);
	}
	function onCellLeave(e?: PointerEvent | FocusEvent) {
		if (e && !isBoundaryCross(e)) return;
		tipPortal?.hide();
	}

	interface Props {
		summary: BenchmarkSummary;
		// See `SummaryTable.svelte` — `false` when the pane is mounted but
		// hidden behind another tab. Inactive panes skip the pin-state
		// subscription so pin clicks elsewhere don't invalidate this
		// derived.
		active?: boolean;
		// See `SummaryTable.svelte` — forwarded to `ModelCellName`.
		benchmarkModalities?: string[];
		// The page's Rank by, for the model hover's Pareto row.
		scoreKey?: ScoreKey;
	}
	let { summary, active = true, benchmarkModalities = undefined, scoreKey }: Props = $props();

	type SortKey = 'model' | `task:${string}`;
	const sort = createSortState<SortKey>({
		urlKeys: ['s.task', 'd.task'],
		ascKeys: ['model']
	});

	function fmt(score: number | undefined): string {
		if (score === undefined) return '';
		return (score * 100).toFixed(2);
	}

	// Trained-on ⚠️ tooltip — single fixed-position portal shared
	// across every cell. 200 ms hide delay so the user can cross
	// onto the bubble.
	const TRAIN_TIP_MAX_WIDTH = 260;
	type TrainTipState = { visible: boolean; text: string; x: number; y: number };
	let trainTip = $state<TrainTipState>({ visible: false, text: '', x: 0, y: 0 });
	let trainTipHideTimer: ReturnType<typeof setTimeout> | null = null;
	const clampX = (x: number) => clampTooltipX(x, TRAIN_TIP_MAX_WIDTH);
	function cancelTrainTipHide() {
		if (trainTipHideTimer !== null) {
			clearTimeout(trainTipHideTimer);
			trainTipHideTimer = null;
		}
	}
	function showTrainTip(e: PointerEvent | FocusEvent) {
		cancelTrainTipHide();
		const el = e.currentTarget as HTMLElement;
		const text = el.dataset.tip ?? '';
		if (!text) return;
		const r = el.getBoundingClientRect();
		trainTip = {
			visible: true,
			text,
			x: clampX(r.left + r.width / 2),
			y: r.bottom
		};
	}
	function hideTrainTip() {
		cancelTrainTipHide();
		trainTipHideTimer = setTimeout(() => {
			trainTip = { ...trainTip, visible: false };
			trainTipHideTimer = null;
		}, 200);
	}

	// Column-header tip — fixed-position portal so it escapes the
	// sticky <th>'s clipping + stacking context (same pattern as
	// SummaryTable). One element reused across every column.
	let taskTipPortal = $state<
		| {
				showFor: (t: HTMLElement, name: string, meta?: TaskMeta) => void;
				hide: () => void;
		  }
		| undefined
	>(undefined);
	// Lookup keyed by task name — cached by `tasksMeta` identity in a
	// WeakMap so filter-driven summary recomputes that return the same
	// `tasksMeta` array don't rebuild the index.
	const _taskMetaCache = new WeakMap<
		readonly (typeof summary.tasksMeta)[number][],
		Map<string, (typeof summary.tasksMeta)[number]>
	>();
	let taskMetaByName = $derived.by(() => {
		const meta = summary.tasksMeta ?? [];
		let cached = _taskMetaCache.get(meta);
		if (!cached) {
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			cached = new Map<string, (typeof summary.tasksMeta)[number]>();
			for (const t of meta) cached.set(t.name, t);
			_taskMetaCache.set(meta, cached);
		}
		return cached;
	});
	function showTaskTip(e: PointerEvent | FocusEvent, taskName: string) {
		taskTipPortal?.showFor(e.currentTarget as HTMLElement, taskName, taskMetaByName.get(taskName));
	}
	function hideTaskTip() {
		taskTipPortal?.hide();
	}

	// Task columns are rendered A→Z so wide leaderboards are scannable.
	// API ordering is whatever the benchmark registered; alphabetising
	// here keeps it stable as the user filters the task set.
	// `summary.tasks` is pre-sorted at the service boundary.
	let sortedTasks = $derived(summary.tasks);
	function scoreFor(row: SummaryRow, task: string): number | undefined {
		return row.scoresByTask[task];
	}
	let taskBests = $derived(bestWorstPerColumn(sortedTasks, summary.rows, scoreFor));
	let best = $derived(taskBests.best);
	let worst = $derived(taskBests.worst);
	// Per-row Set of trained-on task names — cell template would otherwise
	// run `Array.includes` per cell (200×200 = up to 1.2M ops on a re-render).
	// Keyed by `rowId` so experiment variants don't share the base's set.
	let trainedByModel = $derived.by(() => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const m = new Map<string, Set<string>>();
		for (const r of summary.rows) {
			m.set(rowId(r), new Set(r.trainedOnTasks ?? []));
		}
		return m;
	});

	let sortedRows = $derived.by(() => {
		let rows = summary.rows;
		if (sort.key) {
			const dir = sort.dir === 'asc' ? 1 : -1;
			const key = sort.key;
			rows = [...rows].sort((a, b) => {
				if (key === 'model') {
					return (
						a.model.displayName.toLowerCase().localeCompare(b.model.displayName.toLowerCase()) * dir
					);
				}
				const taskName = key.slice(5);
				const va = scoreFor(a, taskName);
				const vb = scoreFor(b, taskName);
				if (va === undefined && vb === undefined) return 0;
				if (va === undefined) return 1;
				if (vb === undefined) return -1;
				return (va - vb) * dir;
			});
		}
		if (!active) return rows;
		return floatPinnedToTop(rows, (r) => pinnedModels.has(rowId(r)), pinnedModels.size);
	});

	// Heaviest table on the page (~100k cells). Stream rows in idle
	// slots during off-screen pre-paint; force-finish when the pane
	// activates so a tab click never reveals a partial table.
	// `lastRowSignature` bails the $effect on its own writes.
	const INITIAL_ROW_CHUNK = 60;
	const ROW_CHUNK_STEP = 80;
	let visibleRows = $state(INITIAL_ROW_CHUNK);
	let growVersion = 0;
	let lastRowSignature = '';
	let rowKickoffTimer: ReturnType<typeof setTimeout> | null = null;
	let wrapEl: HTMLDivElement | undefined = $state();
	let paneActiveMo: MutationObserver | null = null;

	$effect(() => {
		const total = sortedRows.length;
		const signature = `${total}|${sortedRows[0] ? rowId(sortedRows[0]) : ''}|${
			sortedRows[total - 1] ? rowId(sortedRows[total - 1]) : ''
		}`;
		if (signature === lastRowSignature) return;
		lastRowSignature = signature;
		const myVersion = ++growVersion;
		// Already-active pane (deep link) renders everything at once —
		// progressive only makes sense during off-screen pre-paint.
		const pane = wrapEl?.closest('.tab-pane');
		if (!pane || pane.classList.contains('active')) {
			visibleRows = total;
			return;
		}
		visibleRows = Math.min(INITIAL_ROW_CHUNK, total);
		if (visibleRows >= total) return;
		if (rowKickoffTimer) clearTimeout(rowKickoffTimer);
		rowKickoffTimer = setTimeout(() => {
			rowKickoffTimer = null;
			if (myVersion !== growVersion) return;
			const grow = () => {
				if (myVersion !== growVersion) return;
				visibleRows = Math.min(visibleRows + ROW_CHUNK_STEP, total);
				if (visibleRows < total) safeIdle(grow);
			};
			safeIdle(grow);
		}, 60);
	});

	// Force-finish the row chunks the moment the pane activates.
	$effect(() => {
		if (!wrapEl) return;
		const pane = wrapEl.closest('.tab-pane');
		if (!pane) return;
		paneActiveMo?.disconnect();
		paneActiveMo = new MutationObserver(() => {
			if (pane.classList.contains('active')) {
				visibleRows = sortedRows.length;
				growVersion++; // abort any in-flight grow chain
			}
		});
		paneActiveMo.observe(pane, { attributes: true, attributeFilter: ['class'] });
		return () => {
			paneActiveMo?.disconnect();
			paneActiveMo = null;
		};
	});

	let renderedRows = $derived(sortedRows.slice(0, visibleRows));
	// Pinned rows float to the top; the last one draws the divider. Hidden
	// (inactive) panes skip the pin subscription entirely.
	let pinnedCount = $derived.by(() => {
		if (!active || pinnedModels.size === 0) return 0;
		let n = 0;
		while (n < renderedRows.length && pinnedModels.has(rowId(renderedRows[n]))) n++;
		return n;
	});
</script>

<div class="wrap" bind:this={wrapEl}>
	{#if summary.tasks.length === 0}
		<p class="muted">This benchmark has no tasks defined in the mock data.</p>
	{:else}
		<div class="tbl-scroll" use:stickyHScroll>
			<table class="tbl" use:stickyHead>
				<caption class="sr-only">Per-task scores</caption>
				<thead>
					<tr>
						<th scope="col" class="tbl-pin-col tbl-sticky-pin" aria-label="Pinned"></th>
						<th scope="col" class="tbl-sticky-col" aria-sort={sort.aria('model')}>
							<SortHeader {sort} field="model" label="Model" align="left" />
						</th>
						{#each sortedTasks as task (task)}
							{@const k = `task:${task}` as SortKey}
							<th
								scope="col"
								class="tbl-num"
								aria-sort={sort.aria(k)}
								onpointerenter={(e) => showTaskTip(e, task)}
								onpointerleave={hideTaskTip}
								onfocusin={(e) => showTaskTip(e, task)}
								onfocusout={hideTaskTip}
							>
								<SortHeader {sort} field={k} label={task} ellipsis>
									{#snippet info()}
										<InfoDot ariaLabel="What is {task}?" />
									{/snippet}
								</SortHeader>
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each renderedRows as row, i (rowId(row))}
						{@const rid = rowId(row)}
						{@const rowTrained = trainedByModel.get(rid)}
						{@const isPinned = active && pinnedModels.has(rid)}
						<tr
							class="no-zebra"
							class:pinned={isPinned}
							class:pin-last={isPinned && i === pinnedCount - 1}
						>
							<td class="tbl-pin-col tbl-sticky-pin">
								<PinButton name={rid} pinned={isPinned} />
							</td>
							<th
								scope="row"
								class="tbl-sticky-col"
								data-model-type={row.model.modelType}
								onpointerover={(e) => onCellEnter(e, row)}
								onpointerout={onCellLeave}
								onfocusin={(e) => onCellEnter(e, row)}
								onfocusout={onCellLeave}
							>
								<ModelCellName
									model={row.model}
									experiments={row.experiments}
									requiredModalities={benchmarkModalities}
								/>
							</th>
							{#each sortedTasks as task (task)}
								{@const trained = rowTrained?.has(task) ?? false}
								{@const v = scoreFor(row, task)}
								<td
									class="tbl-num {heat(v, worst[task], best[task])}"
									class:tbl-best={v === best[task]}
									class:trained-on={trained}
								>
									{fmt(v)}{#if trained}<button
											type="button"
											class="trained-warn"
											data-tip="Model lists this task in its training datasets — score is not zero-shot."
											aria-label="Trained on this task"
											onpointerenter={showTrainTip}
											onpointerleave={hideTrainTip}
											onfocusin={showTrainTip}
											onfocusout={hideTrainTip}>⚠️</button
										>{/if}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}

	<ModelHoverPortal
		bind:this={tipPortal}
		paretoModels={summary.paretoModels}
		paretoRanges={summary.paretoRanges}
		{scoreKey}
	/>

	{#if trainTip.visible}
		<div
			class="train-tip tip-portal tip-portal-interactive"
			role="tooltip"
			style:left="{trainTip.x}px"
			style:top="{trainTip.y}px"
			onpointerenter={cancelTrainTipHide}
			onpointerleave={hideTrainTip}
		>
			{trainTip.text}
		</div>
	{/if}

	<TaskHoverPortal bind:this={taskTipPortal} />
</div>

<style>
	.wrap {
		padding-top: 8px;
	}
	.muted {
		margin: 0 0 12px;
	}
	/* `.trained-warn` (inline ⚠️ icon) lives in
	   src/lib/styles/leaderboard-table.css — shared with ModelScoreTable.
	   Tooltip lives in a fixed-positioned portal sibling of `.tbl-scroll`
	   so it isn't clipped by the table's overflow-x; JS sets x/y from the
	   icon's getBoundingClientRect, avoiding the browser-native `title`
	   delay. */
	.train-tip {
		max-width: 260px;
		padding: 6px 10px;
		font-size: 11px;
		font-weight: 500;
		line-height: 1.4;
	}
</style>
