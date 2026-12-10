<script lang="ts">
	// Task info tooltip: name (links to the task page), type, metric and
	// description. Shared by the per-task table's column headers and
	// /compare's selected tasks. Fixed-positioned, so callers mount it as a
	// sibling of any overflow / sticky container (see CLAUDE.md "Tooltip
	// portal pattern"). Interactive: the pointer can move into it to follow
	// the link, so hiding waits 200 ms and `keep()` cancels it.
	import { resolve } from '$app/paths';
	import { clampTooltipX } from '$lib/cell-hover';
	import { humanizeType, slug } from '$lib/format';
	import { fmtMetric } from '$lib/metric';
	import type { TaskMeta } from '$lib/types';
	import MarkdownText from './MarkdownText.svelte';

	const MAX_WIDTH = 320;
	type TipState = {
		visible: boolean;
		name: string;
		type: string;
		mainScore: string;
		description: string;
		x: number;
		y: number;
	};
	let tip = $state<TipState>({
		visible: false,
		name: '',
		type: '',
		mainScore: '',
		description: '',
		x: 0,
		y: 0
	});
	let hideTimer: ReturnType<typeof setTimeout> | null = null;

	export function keep() {
		if (hideTimer !== null) {
			clearTimeout(hideTimer);
			hideTimer = null;
		}
	}
	/** Show below `target`; `meta` may be missing (name only). */
	export function showFor(target: HTMLElement, name: string, meta?: Partial<TaskMeta>) {
		keep();
		const r = target.getBoundingClientRect();
		tip = {
			visible: true,
			name,
			type: meta?.type ? humanizeType(meta.type) : '',
			mainScore: meta?.mainScore ?? '',
			description: meta?.description ?? '',
			x: clampTooltipX(r.left + r.width / 2, MAX_WIDTH),
			y: r.bottom
		};
	}
	export function hide() {
		keep();
		hideTimer = setTimeout(() => {
			tip = { ...tip, visible: false };
			hideTimer = null;
		}, 200);
	}
</script>

{#if tip.visible}
	<div
		class="task-tip tip-portal tip-portal-interactive"
		role="tooltip"
		style:left="{tip.x}px"
		style:top="{tip.y}px"
		onpointerenter={keep}
		onpointerleave={hide}
	>
		<a class="task-tip-title" href={resolve('/tasks/[name]', { name: slug(tip.name) })}>
			{tip.name}
		</a>
		{#if tip.type}<span class="task-tip-type">{tip.type}</span>{/if}
		{#if tip.mainScore}
			<span class="task-tip-metric">
				Metric: <strong>{fmtMetric(tip.mainScore)}</strong>
			</span>
		{/if}
		{#if tip.description}
			<span class="task-tip-body"><MarkdownText text={tip.description} /></span>
		{:else}
			<span class="task-tip-empty">No description available.</span>
		{/if}
	</div>
{/if}

<style>
	.task-tip {
		min-width: 220px;
	}
	.task-tip-title {
		display: block;
		font-size: 12px;
		font-weight: 700;
		color: var(--tip-fg);
		margin-bottom: 2px;
		word-break: break-word;
		text-decoration: underline;
		text-decoration-color: color-mix(in srgb, var(--tip-fg) 35%, transparent);
		text-underline-offset: 2px;
	}
	.task-tip-title:hover,
	.task-tip-title:focus-visible {
		text-decoration-color: var(--tip-fg);
	}
	.task-tip-type {
		display: block;
		font-size: 10px;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--primary);
		margin-bottom: 6px;
	}
	.task-tip-metric {
		display: block;
		font-size: 11px;
		color: var(--tip-label);
		margin-bottom: 6px;
	}
	.task-tip-metric strong {
		font-weight: 600;
		color: var(--tip-fg);
	}
	.task-tip-body {
		display: block;
	}
	.task-tip-empty {
		display: block;
		color: var(--tip-label);
		font-style: italic;
	}
</style>
