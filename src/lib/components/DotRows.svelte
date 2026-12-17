<script lang="ts" module>
	export interface DotSeries {
		id: string;
		label: string;
		color: string;
	}
	export interface Dot {
		v: number;
		/** Interval drawn as a whisker, when known. */
		lo?: number | null;
		hi?: number | null;
		/** Accessible description of the value. */
		title: string;
		/** Value as shown in the row readout ("1,234 (1,180–1,290)"). */
		short: string;
		/** Label / value pairs for the one-model hover tooltip. */
		details: [string, string][];
	}
	export interface DotRow {
		key: string;
		label: string;
		/** Version tag after the label ("v2"), in the shared `.bench-version` box. */
		tag?: string | null;
		sub?: string;
		href?: string;
		/** One per series; `null` draws nothing (see `notes`). */
		values: (Dot | null)[];
		/** Per series text in the side column (e.g. zero-shot %). */
		/** `muted`: an unknown value, drawn in grey. */
		side?: { text: string; title: string; warn?: boolean; muted?: boolean }[];
		/** Shown in the track when the row has no dots at all. */
		note?: string;
		/** Per series: why it has no value ("not evaluated"); shown in its lane
		 *  after the series label, and in the tooltip. */
		missing?: (string | null)[];
		loading?: boolean;
		removable?: boolean;
	}
	export interface DotGroup {
		title: string;
		/** Small tag before the title saying what kind of group it is ("Modality"). */
		kind?: string;
		rows: DotRow[];
	}
</script>

<script lang="ts">
	import { clampTooltipX } from '$lib/cell-hover';
	import ChartTip, { type ChartTipRow } from './ChartTip.svelte';
	import HoverPortal from './HoverPortal.svelte';
	import InfoDot from './InfoDot.svelte';

	// Dot plot over grouped rows: one dot per series (model) per row, with an
	// optional interval whisker, on one shared x axis. Each series sits on its
	// own lane inside the row so overlapping intervals stay readable.
	interface Props {
		series: DotSeries[];
		groups: DotGroup[];
		domain: [number, number];
		ticks: number[];
		format: (v: number) => string;
		/** Header of the side column; no side column when omitted. */
		sideTitle?: string;
		/** Explainer for the side column, behind an info dot in its header. */
		sideInfo?: string;
		/** What the x axis measures, shown next to the ticks (top and bottom). */
		axisLabel?: string;
		/** Explainer for the axis label, behind an info dot. */
		axisInfo?: string;
		/** Adds "Learn more" to the axis explainer (opens the full explanation). */
		onAxisLearnMore?: () => void;
		/** Tooltip subtitle saying what the values are. */
		valueLabel?: string;
		onRemove?: (key: string) => void;
		ariaLabel: string;
	}
	let {
		series,
		groups,
		domain,
		ticks,
		format,
		sideTitle,
		sideInfo,
		axisLabel,
		axisInfo,
		onAxisLearnMore,
		valueLabel,
		onRemove,
		ariaLabel
	}: Props = $props();

	// Height of one model's lane: fits a dot or a one-line note.
	const LANE = 12;
	const pct = (v: number) =>
		Math.max(0, Math.min(100, ((v - domain[0]) / (domain[1] - domain[0] || 1)) * 100));
	let lanes = $derived(series.length);

	// Tooltips. Hovering a dot or its interval shows that one model; keyboard
	// focus on a row (one tab stop) reads out every model.
	let root: HTMLDivElement | undefined = $state();
	let tip = $state<{
		row: DotRow;
		/** Series index for a one-model tip; `null` for the whole row. */
		i: number | null;
		left: number;
		top: number;
		flipX: boolean;
	} | null>(null);
	const HIT = 8;
	function hoverRow(e: PointerEvent, row: DotRow) {
		if (!root || row.loading) return (tip = null);
		const track = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const lane = Math.floor((e.clientY - track.top - 3) / LANE);
		const d = row.values[lane];
		if (!d) return (tip = null);
		const px = (v: number) => (pct(v) / 100) * track.width;
		const x = e.clientX - track.left;
		const lo = Math.min(px(d.lo ?? d.v), px(d.v)) - HIT;
		const hi = Math.max(px(d.hi ?? d.v), px(d.v)) + HIT;
		if (x < lo || x > hi) return (tip = null);
		const box = root.getBoundingClientRect();
		const left = track.left - box.left + px(d.v);
		tip = {
			row,
			i: lane,
			left,
			top: track.top - box.top + 3 + LANE / 2 + lane * LANE,
			flipX: left > box.width - 260
		};
	}
	function focusRow(e: FocusEvent, row: DotRow) {
		if (!root || row.loading) return;
		const box = root.getBoundingClientRect();
		const track = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const left = track.left - box.left + track.width / 2;
		tip = { row, i: null, left, top: track.top - box.top, flipX: left > box.width - 320 };
	}
	function seriesTip(row: DotRow, i: number): ChartTipRow[] {
		const d = row.values[i];
		const side = row.side?.[i];
		const rows: ChartTipRow[] = (d?.details ?? []).map(([label, value]) => ({ label, value }));
		if (side && sideTitle) rows.push({ label: sideTitle, value: side.text });
		return rows;
	}
	function tipRows(row: DotRow): ChartTipRow[] {
		return series.map((s, i) => {
			const d = row.values[i];
			const side = row.side?.[i];
			return {
				color: s.color,
				label: s.label,
				value: d ? d.short : (row.missing?.[i] ?? row.note ?? 'No score'),
				muted: !d,
				extra: side?.text
			};
		});
	}
	// One accessible description per row: every series' value or why it has none.
	function rowSummary(row: DotRow): string {
		const name = row.tag ? `${row.label} ${row.tag}` : row.label;
		if (row.loading) return `${name}: loading`;
		const parts = series.map((s, i) => {
			const d = row.values[i];
			const side = row.side?.[i];
			const value = d ? d.title : `${s.label}: ${row.missing?.[i] ?? row.note ?? 'no score'}`;
			return side && sideTitle && d ? `${value}; ${sideTitle}: ${side.title}` : value;
		});
		return `${name}. ${parts.map((t) => t.replace(/\.$/, '')).join('. ')}.`;
	}

	// Header explainers (side column / axis label).
	// With "Learn more" the tip is interactive: hiding waits a moment so the
	// pointer can cross from the dot into it (as the Summary table's header tip).
	let info = $state<{
		title?: string;
		text: string;
		x: number;
		y: number;
		learnMore?: () => void;
	} | null>(null);
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	function showInfo(
		e: PointerEvent | FocusEvent,
		text: string,
		title?: string,
		learnMore?: () => void
	) {
		clearTimeout(hideTimer);
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		info = { title, text, x: clampTooltipX(r.left + r.width / 2, 360), y: r.bottom, learnMore };
	}
	function hideInfo() {
		clearTimeout(hideTimer);
		if (!info?.learnMore) return (info = null);
		hideTimer = setTimeout(() => (info = null), 200);
	}
</script>

<div
	class="dot-rows"
	bind:this={root}
	style:--lanes={lanes}
	class:has-side={!!sideTitle}
	role="group"
	aria-label={ariaLabel}
>
	{@render axis('top')}
	{#each groups as g, gi (g.title)}
		<!-- Groups with a kind get one heading per kind ("Domain"), and the group
		     ("Law") moves into each row's sub-line: most groups hold a single
		     benchmark, so a heading per group nearly doubled the height. -->
		{#if g.kind ? g.kind !== groups[gi - 1]?.kind : g.title}
			<div class="group-title">
				{#if g.kind}<span class="group-kind">{g.kind}</span>{:else}<span>{g.title}</span>{/if}
			</div>
		{/if}
		{#each g.rows as r (r.key)}
			<div class="row" class:loading={r.loading}>
				<div class="label">
					{#if r.href}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- callers pass resolved hrefs -->
						<a href={r.href}
							>{r.label}{#if r.tag}<span class="bench-version">{r.tag}</span>{/if}</a
						>
					{:else}
						<span class="label-text"
							>{r.label}{#if r.tag}<span class="bench-version">{r.tag}</span>{/if}</span
						>
					{/if}
					{#if r.sub || (g.kind && g.title)}<span class="sub"
							>{#if g.kind && g.title}<span class="sub-group">{g.title}</span>{#if r.sub}<span
										aria-hidden="true">&nbsp;·&nbsp;</span
									>{/if}{/if}{r.sub ?? ''}</span
						>{/if}
				</div>
				<!-- One tab stop per row: focus shows the same tooltip as hover, and
				     the accessible name reads out every series. Focus only reveals the
				     tooltip, so a non-interactive role is right. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					class="track"
					style:--h="{6 + lanes * LANE}px"
					role="img"
					tabindex="0"
					aria-label={rowSummary(r)}
					onpointermove={(e) => hoverRow(e, r)}
					onpointerleave={() => (tip = null)}
					onfocus={(e) => focusRow(e, r)}
					onblur={() => (tip = null)}
				>
					{#each ticks as t (t)}
						<span class="grid" style:left="{pct(t)}%"></span>
					{/each}
					{#if r.loading}
						<span class="skel"></span>
					{:else if r.values.every((d) => d === null) && r.note && !r.missing}
						<span class="note">{r.note}</span>
					{:else}
						{#each series as s, i (s.id)}
							{@const d = r.values[i]}
							{@const top = 3 + LANE / 2 + i * LANE}
							{#if !d && r.missing?.[i]}
								<!-- The lane colour says whose note it is; the row's label
								     (read by screen readers) carries the name. -->
								<span
									class="lane-note"
									style:top="{top}px"
									style:--c={s.color}
									title="{s.label}: {r.missing[i]}">{r.missing[i]}</span
								>
							{/if}
							{#if d}
								{#if d.lo != null && d.hi != null}
									<span
										class="whisker"
										style:left="{pct(d.lo)}%"
										style:width="{pct(d.hi) - pct(d.lo)}%"
										style:top="{top}px"
										style:--c={series[i].color}
									></span>
								{/if}
								<span
									class="dot"
									style:left="{pct(d.v)}%"
									style:top="{top}px"
									style:--c={series[i].color}
								></span>
							{/if}
						{/each}
					{/if}
				</div>
				{#if sideTitle}
					<!-- Covered by the track's accessible name. -->
					<div class="side" aria-hidden="true">
						{#each series as s, i (s.id)}
							{@const cell = r.side?.[i]}
							<span
								class="side-cell"
								class:warn={cell?.warn}
								class:muted={cell?.muted}
								style:--c={s.color}
								title={cell?.title ?? ''}>{cell?.text ?? ''}</span
							>
						{/each}
					</div>
				{/if}
				{#if r.removable && onRemove}
					<button
						type="button"
						class="remove"
						onclick={() => onRemove(r.key)}
						aria-label="Remove {r.label}{r.tag ? ` ${r.tag}` : ''}"
						title="Remove {r.label}{r.tag ? ` ${r.tag}` : ''}">×</button
					>
				{:else}
					<span class="x-slot"></span>
				{/if}
			</div>
		{/each}
	{/each}
	{@render axis('bottom')}
	{#if tip && tip.i !== null}
		<ChartTip
			left={tip.left}
			top={tip.top}
			flipX={tip.flipX}
			title={series[tip.i].label}
			sub={tip.row.tag ? `${tip.row.label} ${tip.row.tag}` : tip.row.label}
			rows={seriesTip(tip.row, tip.i)}
		/>
	{:else if tip}
		<ChartTip
			left={tip.left}
			top={tip.top}
			flipX={tip.flipX}
			title={tip.row.tag ? `${tip.row.label} ${tip.row.tag}` : tip.row.label}
			sub={valueLabel}
			rows={tipRows(tip.row)}
			extraTitle={sideTitle}
		/>
	{/if}
</div>
<HoverPortal
	visible={!!info}
	title={info?.title}
	x={info?.x ?? 0}
	y={info?.y ?? 0}
	interactive={!!info?.learnMore}
	onPointerEnter={() => clearTimeout(hideTimer)}
	onPointerLeave={hideInfo}
>
	{info?.text}
	{#if info?.learnMore}
		<button
			type="button"
			class="tip-learn-more"
			onclick={() => {
				const open = info?.learnMore;
				info = null;
				open?.();
			}}>Learn more</button
		>
	{/if}
</HoverPortal>

{#snippet axis(where: 'top' | 'bottom')}
	<div class="row axis-row {where}">
		<span class="axis-label"
			>{axisLabel ?? ''}{#if axisInfo && axisLabel && where === 'top'}<InfoDot
					as="button"
					ariaLabel="What is the {axisLabel}?"
					onPointerEnter={(e) => showInfo(e, axisInfo, axisLabel, onAxisLearnMore)}
					onPointerLeave={hideInfo}
					onFocusIn={(e) => showInfo(e, axisInfo, axisLabel, onAxisLearnMore)}
					onFocusOut={(e) => {
						// Tabbing into the tip's "Learn more" keeps it open.
						const to = e.relatedTarget as Node | null;
						if (to && (to as Element).closest?.('.hover-portal')) return;
						hideInfo();
					}}
				/>{/if}</span
		>
		<div class="track axis" aria-hidden="true">
			{#each ticks as t (t)}
				<!-- End ticks align inwards so they stay clear of the axis label and side column. -->
				<span class="tick" class:start={pct(t) < 4} class:end={pct(t) > 96} style:left="{pct(t)}%"
					>{format(t)}</span
				>
			{/each}
		</div>
		{#if sideTitle}
			<span class="side-head"
				>{#if where === 'top'}{sideTitle}{#if sideInfo}<InfoDot
							as="button"
							ariaLabel="What is {sideTitle}?"
							onPointerEnter={(e) => showInfo(e, sideInfo)}
							onPointerLeave={() => (info = null)}
							onFocusIn={(e) => showInfo(e, sideInfo)}
							onFocusOut={() => (info = null)}
						/>{/if}{/if}</span
			>
		{/if}
		<span class="x-slot"></span>
	</div>
{/snippet}

<style>
	.dot-rows {
		--label-w: minmax(150px, 240px);
		--side-w: calc(var(--lanes) * 44px);
		position: relative;
		display: flex;
		flex-direction: column;
	}
	.row {
		display: grid;
		grid-template-columns: var(--label-w) minmax(0, 1fr) 22px;
		grid-template-areas: 'label track x';
		gap: 12px;
		align-items: center;
		padding: 3px 0;
		border-top: 1px solid var(--border);
	}
	.has-side .row {
		grid-template-columns: var(--label-w) minmax(0, 1fr) var(--side-w) 22px;
		grid-template-areas: 'label track side x';
	}
	.label,
	.axis-label {
		grid-area: label;
	}
	.track {
		grid-area: track;
	}
	.side,
	.side-head {
		grid-area: side;
	}
	.remove,
	.x-slot {
		grid-area: x;
	}
	.axis-row {
		border-top: none;
		padding: 0 0 4px;
	}
	.axis-row.bottom {
		padding: 6px 0 0;
		border-top: 1px solid var(--border);
	}
	.axis-label {
		font-size: 11.5px;
		font-weight: 600;
		color: var(--text-muted);
		text-align: right;
	}
	.group-title {
		display: flex;
		align-items: baseline;
		gap: 8px;
		padding: 14px 0 4px;
		font-size: 13.5px;
		font-weight: 700;
		color: var(--ink-strong);
	}
	.group-kind {
		font-size: 10.5px;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--text-subtle);
	}
	.label {
		display: flex;
		flex-direction: column;
		gap: 1px;
		min-width: 0;
	}
	.label a,
	.label-text {
		font-size: 13px;
		font-weight: 600;
		color: var(--ink-strong);
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.label a:hover {
		color: var(--primary-strong);
		text-decoration: underline;
	}
	.sub {
		font-size: 11.5px;
		color: var(--text-subtle);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.sub-group {
		color: var(--text-muted);
		font-weight: 600;
	}
	.track {
		position: relative;
		height: var(--h, 20px);
		border-radius: 4px;
	}
	.track:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}
	.track.axis {
		height: 16px;
	}
	.tick {
		position: absolute;
		top: 0;
		transform: translateX(-50%);
		font-size: 11px;
		color: var(--text-subtle);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.tick.start {
		transform: none;
	}
	.tick.end {
		transform: translateX(-100%);
	}
	.grid {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 1px;
		background: var(--border);
	}
	.whisker {
		position: absolute;
		height: 2px;
		margin-top: -1px;
		border-radius: 1px;
		background: color-mix(in srgb, var(--c) 55%, transparent);
	}
	.dot {
		position: absolute;
		width: 9px;
		height: 9px;
		margin: -4.5px 0 0 -4.5px;
		border-radius: 50%;
		background: var(--c);
		box-shadow: 0 0 0 1.5px var(--surface);
	}
	.note {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		font-size: 12px;
		font-style: italic;
		color: var(--text-subtle);
	}
	.skel {
		position: absolute;
		left: 0;
		right: 30%;
		top: 50%;
		height: 8px;
		margin-top: -4px;
		border-radius: 4px;
		background: var(--surface-muted);
	}
	.side-head {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-subtle);
		text-align: center;
	}
	.lane-note {
		position: absolute;
		left: 4px;
		transform: translateY(-50%);
		max-width: calc(100% - 8px);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 10.5px;
		font-style: italic;
		line-height: 12px;
		color: color-mix(in srgb, var(--c) 70%, var(--text-subtle));
		/* Hides the grid lines behind it; the page colour, so no visible box. */
		z-index: 1;
		padding: 0 4px;
		background: var(--bg);
	}
	.side {
		display: grid;
		grid-template-columns: repeat(var(--lanes), 1fr);
	}
	.side-cell {
		font-size: 12px;
		font-weight: 600;
		text-align: center;
		color: var(--c);
		font-variant-numeric: tabular-nums;
	}
	.side-cell.muted {
		color: var(--text-subtle);
		font-weight: 500;
	}
	.side-cell.warn {
		text-decoration: underline dotted;
		text-underline-offset: 3px;
	}
	.remove {
		width: 20px;
		height: 20px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: none;
		color: var(--text-subtle);
		font-size: 15px;
		line-height: 1;
		cursor: pointer;
		opacity: 0;
	}
	.row:hover .remove,
	.remove:focus-visible {
		opacity: 1;
	}
	.remove:hover {
		background: var(--surface-muted);
		color: var(--text);
	}
	@media (max-width: 720px) {
		.dot-rows {
			--label-w: minmax(110px, 140px);
			--side-w: calc(var(--lanes) * 34px);
		}
	}
	/* Phones: the label moves above the track so the plot keeps its width. */
	@media (max-width: 640px) {
		.row,
		.has-side .row {
			grid-template-columns: minmax(0, 1fr) 22px;
			grid-template-areas: 'label x' 'track track';
			row-gap: 4px;
		}
		.has-side .row {
			grid-template-columns: minmax(0, 1fr) var(--side-w) 22px;
			grid-template-areas: 'label label x' 'track side side';
		}
		.axis-label {
			text-align: left;
		}
		/* The axis row needs no label line of its own at the bottom. */
		.axis-row.bottom .axis-label {
			display: none;
		}
		.remove {
			opacity: 1;
		}
		/* Every other tick label, so they don't collide. */
		.tick:nth-of-type(even) {
			display: none;
		}
	}
</style>
