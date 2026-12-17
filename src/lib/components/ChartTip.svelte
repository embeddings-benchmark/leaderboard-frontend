<script lang="ts" module>
	export interface ChartTipRow {
		/** Series colour (a CSS colour or `var(--token)`); no swatch when omitted. */
		color?: string;
		label: string;
		value: string;
		/** Greyed: a note rather than a value ("not evaluated"). */
		muted?: boolean;
		/** Optional third column (e.g. zero-shot share), under `extraTitle`. */
		extra?: string;
	}
</script>

<script lang="ts">
	// Read-only chart tooltip, in the `.chart-tip` shell `ScatterChart` uses: placed
	// above-right of (left, top) inside the chart's positioned wrapper, and
	// flipped left / below near the edges. Used by the /compare charts.
	interface Props {
		left: number;
		top: number;
		flipX?: boolean;
		below?: boolean;
		title: string;
		sub?: string;
		rows: ChartTipRow[];
		/** Header of the `extra` column; the column shows only when set. */
		extraTitle?: string;
	}
	let { left, top, flipX = false, below = false, title, sub, rows, extraTitle }: Props = $props();
</script>

<div
	class="chart-tip"
	class:flip-x={flipX}
	class:below
	style:left="{left}px"
	style:top="{top}px"
	aria-hidden="true"
>
	<strong>{title}</strong>
	{#if sub}<span class="sub">{sub}</span>{/if}
	<dl class:has-extra={!!extraTitle}>
		{#if extraTitle}
			<span></span><span></span><span class="extra-head">{extraTitle}</span>
		{/if}
		{#each rows as r (r.label)}
			<dt style:--c={r.color}>
				{#if r.color}<span class="swatch"></span>{/if}{r.label}
			</dt>
			<dd class:muted={r.muted}>{r.value}</dd>
			{#if extraTitle}<dd class="extra">{r.extra ?? ''}</dd>{/if}
		{/each}
	</dl>
</div>

<style>
	/* Shell (position, flips, title) is `.chart-tip` in app.css. */
	/* Size to the content: as an absolutely positioned box near the
	   container's right edge it would otherwise shrink to the space left. */
	.chart-tip {
		width: max-content;
		max-width: min(520px, calc(100vw - 24px));
		pointer-events: none;
	}
	.sub {
		display: block;
		font-size: 11px;
		color: var(--tip-label);
	}
	dl {
		display: grid;
		grid-template-columns: minmax(0, max-content) auto;
		gap: 2px 12px;
		margin: 6px 0 0;
	}
	dl.has-extra {
		grid-template-columns: minmax(0, max-content) auto auto;
	}
	.extra-head {
		font-size: 10px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		text-align: right;
		color: var(--tip-label);
	}
	dd.extra {
		font-weight: 500;
		color: var(--tip-label);
	}
	dt {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--tip-label);
	}
	dd {
		margin: 0;
		text-align: right;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	dd.muted {
		font-weight: 400;
		font-style: italic;
		color: var(--tip-label);
	}
	.swatch {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--c);
	}
</style>
