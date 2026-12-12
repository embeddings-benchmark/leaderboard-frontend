<script lang="ts" module>
	export interface FrontierItem {
		/** `rowId` — unique per experiment variant; the `{#each}` key. */
		id: string;
		/** Canonical `org/name`: link target and hover title. */
		name: string;
		displayName: string;
		/** Experiment kwargs label for variant rows (`''` for base rows). */
		variant: string;
		modelType: string;
		/** Left-hand detail under the name (score). */
		detail: string;
		/** Right-hand detail under the name (size / release date). */
		meta: string;
	}
</script>

<script lang="ts">
	// Shared shell for the Performance per Model Size / over Time tabs: an
	// optional caveat note, the chart, and a side panel listing the models on
	// the frontier. `color` is the chart's
	// frontier line colour, reused by the line joining the panel's dots.
	import type { ScatterSpec } from '$lib/charts/figures';
	import { resolve } from '$app/paths';
	import { modelPath } from '$lib/format';
	import ScatterChart from './ScatterChart.svelte';

	interface Props {
		spec: ScatterSpec;
		height: number;
		color: string;
		/** Optional caveat shown above the chart. */
		note?: string;
		title: string;
		items: FrontierItem[];
		/** Draw the points' 95% intervals. */
		showCi?: boolean;
	}
	let { spec, height, color, note = '', title, items, showCi = false }: Props = $props();
	// Both tabs stay mounted, so the heading id must be per-instance.
	const headingId = $props.id();
	// Hovering or focusing a panel entry shows its point's tooltip on the
	// chart; hovering a point highlights its panel entry. Clicking an entry
	// opens the model page; clicking a point pins it.
	let highlight = $state<string | null>(null);
	let hovered = $state<string | null>(null);
</script>

<div class="frontier-chart" style:--frontier={color}>
	{#if note}
		<p class="note">{note}</p>
	{/if}
	<div class="layout">
		<div class="chart">
			<ScatterChart {spec} {height} {color} {highlight} {showCi} bind:hovered />
		</div>
		{#if items.length > 0}
			<aside class="panel" aria-labelledby={headingId} style:--panel-max="{height}px">
				<h3 id={headingId}>{title} <span class="count">{items.length}</span></h3>
				<ol>
					{#each items as item (item.id)}
						<li
							data-model-type={item.modelType}
							class:active={hovered === item.id}
							onpointerenter={() => (highlight = item.id)}
							onpointerleave={() => (highlight = null)}
							onfocusin={() => (highlight = item.id)}
							onfocusout={() => (highlight = null)}
						>
							<a
								class="name"
								href={resolve('/models/[...name=modelName]', { name: modelPath(item.name) })}
								title={item.name}
							>
								<span class="tbl-model-name">{item.displayName}</span>
							</a>
							{#if item.variant}
								<span class="variant">{item.variant}</span>
							{/if}
							<span class="detail">{item.detail}</span>
							<span class="meta">{item.meta}</span>
						</li>
					{/each}
				</ol>
			</aside>
		{/if}
	</div>
</div>

<style>
	.note {
		margin: 0 0 12px;
		font-size: 12px;
		color: var(--text-subtle);
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 240px;
		gap: 16px;
		align-items: start;
	}
	.chart {
		min-width: 0;
	}
	/* Capped to the chart's height; long lists scroll inside. */
	.panel {
		display: flex;
		max-height: var(--panel-max);
		flex-direction: column;
		border: 1px solid var(--border);
		border-radius: 12px;
		background: var(--surface);
		overflow: hidden;
	}
	h3 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		padding: 10px 12px 8px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--text-muted);
	}
	.count {
		padding: 0 7px;
		border-radius: 999px;
		background: var(--surface-muted);
		color: var(--ink-strong);
		font-variant-numeric: tabular-nums;
		line-height: 18px;
	}
	ol {
		margin: 0;
		padding: 0 6px 6px;
		list-style: none;
		overflow-y: auto;
	}
	/* Name on top (long names wrap rather than truncate), details beneath. */
	.panel li {
		display: grid;
		grid-template-columns: 6px minmax(0, 1fr) auto;
		grid-template-areas:
			'dot name name'
			'. variant variant'
			'. detail meta';
		column-gap: 8px;
		position: relative;
		padding: 5px 6px;
		border-radius: 6px;
	}
	.panel li:hover,
	.panel li.active {
		background: var(--row-hover);
	}
	/* Dot in the frontier line's color ties each entry to the chart. */
	/* The list mirrors the chart: blue dots (the frontier points) strung on
	   the grey frontier line. */
	.panel li::before {
		content: '';
		grid-area: dot;
		/* Pinned to the first line of the name, which may wrap. */
		align-self: start;
		position: relative;
		z-index: 1;
		margin-top: 5px;
		width: 8px;
		height: 8px;
		margin-left: -1px;
		border-radius: 50%;
		background: var(--primary);
	}
	/* Connector through the dot column, centred on the dots (14px down: 5px
	   padding + 5px margin + 4px radius); the first starts and the last ends
	   at its dot. Kept inside each row so hover backgrounds don't cut it. */
	.panel li::after {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		left: 8px;
		width: 2px;
		background: var(--frontier);
	}
	.panel li:first-child::after {
		top: 14px;
	}
	.panel li:last-child::after {
		bottom: auto;
		height: 14px;
	}
	.panel li:only-child::after {
		display: none;
	}
	.name {
		grid-area: name;
		font-size: 13px;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	/* Same purple as the variant chip under model names in the tables. */
	.variant {
		grid-area: variant;
		font-size: 11px;
		color: var(--tint-purple-fg);
		overflow-wrap: anywhere;
	}
	.detail,
	.meta {
		font-size: 11px;
		color: var(--text-subtle);
		font-variant-numeric: tabular-nums;
	}
	.detail {
		grid-area: detail;
	}
	.meta {
		grid-area: meta;
	}
	@media (max-width: 900px) {
		.layout {
			grid-template-columns: minmax(0, 1fr);
		}
		.panel {
			max-height: 320px;
		}
	}
</style>
