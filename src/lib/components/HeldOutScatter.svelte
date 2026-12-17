<script lang="ts">
	// Public vs. held-out scatter for /compare: every model of the benchmark in
	// grey, the compared ones in their series colour, and the least-squares
	// line with a ±1 SD band of the residuals. Above the band = higher on the
	// public tasks than the held-out score predicts. Plain SVG + CSS tokens.
	// Hover shows the nearest model's scores; the compared models' dots are
	// also focusable and show the same tooltip.
	import { linearScale } from '$lib/charts/scale';
	import type { HeldOutFit, HeldOutPoint } from '$lib/compare';
	import ChartTip from './ChartTip.svelte';

	interface Highlight extends HeldOutPoint {
		color: string;
	}
	interface Props {
		fit: HeldOutFit;
		highlights: Highlight[];
		/** Metric the means are of, shown in grey under each axis title. */
		metric: string;
		height?: number;
		ariaLabel: string;
	}
	let { fit, highlights, metric, height = 370, ariaLabel }: Props = $props();

	const M = { t: 14, r: 18, b: 60, l: 68 };
	let width = $state(720);
	let plotW = $derived(Math.max(width - M.l - M.r, 60));
	let plotH = $derived(Math.max(height - M.t - M.b, 60));

	const fmt = (v: number) => String(Math.round(v));
	let all = $derived([...fit.points, ...highlights]);
	let x = $derived(
		linearScale(
			Math.min(...all.map((p) => p.heldOut)),
			Math.max(...all.map((p) => p.heldOut)),
			[0, plotW],
			fmt
		)
	);
	let y = $derived(
		linearScale(
			Math.min(...all.map((p) => p.public)),
			Math.max(...all.map((p) => p.public)),
			[plotH, 0],
			fmt
		)
	);
	let lineAt = (v: number) => fit.intercept + fit.slope * v;
	let [x0, x1] = $derived(x.domain);
	// ±1 SD of the residuals around the line. Drawn unclamped: the plot's
	// clip path trims it. Clamping the corners instead skews the band into a
	// wedge whenever the line leaves the plot (e.g. a negative intercept).
	let band = $derived.by(() => {
		const sd = fit.residualSd;
		return [
			`M${x(x0)},${y(lineAt(x0) + sd)}`,
			`L${x(x1)},${y(lineAt(x1) + sd)}`,
			`L${x(x1)},${y(lineAt(x1) - sd)}`,
			`L${x(x0)},${y(lineAt(x0) - sd)}Z`
		].join('');
	});
	const flipLabel = (h: HeldOutPoint) => x(h.heldOut) > plotW * 0.66;
	let highlightIds = $derived(new Set(highlights.map((h) => h.id)));
	let field = $derived(fit.points.filter((p) => !highlightIds.has(p.id)));
	// Point labels need room; on narrow plots the list under the chart names them.
	let showLabels = $derived(plotW >= 420);

	let hovered = $state<(HeldOutPoint & { color?: string }) | null>(null);
	const HIT = 14;
	function onMove(e: PointerEvent) {
		const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
		const px = e.clientX - box.left - M.l;
		const py = e.clientY - box.top - M.t;
		let best: (HeldOutPoint & { color?: string }) | null = null;
		let bestD = HIT * HIT;
		// Compared models win ties: they're drawn on top.
		for (const p of [...field, ...highlights]) {
			const d = (x(p.heldOut) - px) ** 2 + (y(p.public) - py) ** 2;
			if (d <= bestD) {
				best = p;
				bestD = d;
			}
		}
		hovered = best;
	}
	const sign = (v: number) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(1);
	function describe(p: HeldOutPoint): string {
		return `${p.label}: private ${p.heldOut.toFixed(1)}, public ${p.public.toFixed(1)}, ${sign(p.public - lineAt(p.heldOut))} from the line`;
	}
</script>

<div class="held-out" bind:clientWidth={width}>
	<svg
		{width}
		{height}
		role="group"
		aria-label={ariaLabel}
		onpointermove={onMove}
		onpointerleave={() => (hovered = null)}
	>
		<defs>
			<clipPath id="held-out-clip"><rect width={plotW} height={plotH} /></clipPath>
		</defs>
		<g transform="translate({M.l},{M.t})">
			{#each y.ticks as t (t.value)}
				<line class="grid" x1="0" x2={plotW} y1={y(t.value)} y2={y(t.value)} />
				<text class="tick" x="-8" y={y(t.value)} dy="0.32em" text-anchor="end">{t.label}</text>
			{/each}
			{#each x.ticks as t (t.value)}
				<line class="grid" x1={x(t.value)} x2={x(t.value)} y1="0" y2={plotH} />
				<text class="tick" x={x(t.value)} y={plotH + 16} text-anchor="middle">{t.label}</text>
			{/each}
			<text class="axis" x={plotW / 2} y={plotH + 36} text-anchor="middle">Private score</text>
			<text class="axis-sub" x={plotW / 2} y={plotH + 52} text-anchor="middle">{metric}</text>
			<text class="axis" transform="translate({-52},{plotH / 2}) rotate(-90)" text-anchor="middle"
				>Public score</text
			>
			<text
				class="axis-sub"
				transform="translate({-38},{plotH / 2}) rotate(-90)"
				text-anchor="middle">{metric}</text
			>
			<g clip-path="url(#held-out-clip)">
				<path class="band" d={band} />
				<line class="fit" x1={x(x0)} x2={x(x1)} y1={y(lineAt(x0))} y2={y(lineAt(x1))} />
			</g>
			{#each field as p (p.id)}
				<circle class="field" cx={x(p.heldOut)} cy={y(p.public)} r="3.5" aria-hidden="true" />
			{/each}
			{#if hovered && !highlightIds.has(hovered.id)}
				<circle class="ring" cx={x(hovered.heldOut)} cy={y(hovered.public)} r="6" />
			{/if}
			{#each highlights as h (h.id)}
				<g style:--c={h.color}>
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<circle
						class="pick"
						cx={x(h.heldOut)}
						cy={y(h.public)}
						r="6"
						role="img"
						tabindex="0"
						aria-label={describe(h)}
						onfocus={() => (hovered = h)}
						onblur={() => (hovered = null)}
					/>
					<!-- Right of the dot, or left of it in the right third so it stays in the plot. -->
					{#if showLabels}<text
							class="pick-label"
							x={x(h.heldOut) + (flipLabel(h) ? -9 : 9)}
							y={y(h.public)}
							dy="0.32em"
							text-anchor={flipLabel(h) ? 'end' : 'start'}
							aria-hidden="true">{h.label}</text
						>{/if}
				</g>
			{/each}
		</g>
	</svg>
	{#if hovered}
		{@const left = M.l + x(hovered.heldOut)}
		{@const top = M.t + y(hovered.public)}
		<ChartTip
			{left}
			{top}
			flipX={left > width - 320}
			below={top < 120}
			title={hovered.label}
			sub={metric}
			rows={[
				{ label: 'Private score', value: hovered.heldOut.toFixed(1) },
				{ label: 'Public score', value: hovered.public.toFixed(1) },
				{ label: 'Predicted public', value: lineAt(hovered.heldOut).toFixed(1) },
				{ label: 'Above the line by', value: sign(hovered.public - lineAt(hovered.heldOut)) }
			]}
		/>
	{/if}
</div>

<style>
	.held-out {
		position: relative;
		width: 100%;
		max-width: 760px;
	}
	svg {
		display: block;
		overflow: visible;
	}
	.grid {
		stroke: var(--border);
	}
	.tick {
		font-size: 11px;
		fill: var(--text-subtle);
		font-variant-numeric: tabular-nums;
	}
	.axis {
		font-size: 12px;
		font-weight: 600;
		fill: var(--text-muted);
	}
	.axis-sub {
		font-size: 11px;
		fill: var(--text-subtle);
	}
	.band {
		fill: var(--surface-muted);
		stroke: none;
	}
	.fit {
		stroke: var(--text-subtle);
		stroke-width: 1.5;
		stroke-dasharray: 5 4;
	}
	.field {
		fill: var(--text-subtle);
		opacity: 0.45;
	}
	.pick {
		fill: var(--c);
		stroke: var(--surface);
		stroke-width: 2;
	}
	.pick:focus-visible {
		outline: none;
		stroke: var(--ink-strong);
	}
	.ring {
		fill: none;
		stroke: var(--ink-strong);
		stroke-width: 1.5;
		pointer-events: none;
	}
	.pick-label {
		font-size: 12px;
		font-weight: 600;
		fill: var(--c);
		paint-order: stroke;
		stroke: var(--surface);
		stroke-width: 3px;
	}
</style>
