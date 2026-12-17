<script lang="ts">
	// Hand-drawn SVG scatter for the Perf × Size / Perf × Time tabs: grey off-frontier points, frontier points on top, a step frontier
	// line, an optional dashed reference line, and a hover tooltip. Colours are
	// theme CSS variables, so light/dark needs no wiring. Hovering a point
	// shows its tooltip (with a link to the model page; it stays open while
	// the pointer moves onto it); clicking a point pins / unpins the model. `highlight` lets a list
	// outside the chart (the frontier side panel) point at a model, and
	// `hovered` reports the point under the pointer back to it.
	import { resolve } from '$app/paths';
	import type { ScatterPoint, ScatterSpec } from '$lib/charts/figures';
	import { linearScale, logScale, stepPath, timeScale } from '$lib/charts/scale';
	import { modelPath } from '$lib/format';
	import { pinnedModels } from '$lib/stores/pinned.svelte';
	import PinButton from './PinButton.svelte';

	interface Props {
		spec: ScatterSpec;
		height: number;
		/** Frontier line colour (a CSS colour or `var(--token)`). */
		color: string;
		/** Point to show as hovered (e.g. from a side panel), by id. */
		highlight?: string | null;
		/** Point under the pointer, by id; bindable. */
		hovered?: string | null;
		/** Draw each point's 95% interval (`ScatterPoint.ci`) as a whisker. */
		showCi?: boolean;
	}
	let {
		spec,
		height,
		color,
		highlight = null,
		hovered = $bindable(null),
		showCi = false
	}: Props = $props();

	const R = 4.5;
	const R_PINNED = 5.5;
	const HIT_RADIUS = 14;

	let width = $state(800);
	const MARGIN_T = 16;
	let marginB = $derived(spec.x.subtitle ? 64 : 48);
	let plotH = $derived(Math.max(height - MARGIN_T - marginB, 50));

	let xScale = $derived.by(() => {
		const xs = spec.points.map((p) => p.x);
		const lo = xs.length ? Math.min(...xs) : 1;
		const hi = xs.length ? Math.max(...xs) : 10;
		const range: [number, number] = [0, plotW];
		return spec.x.kind === 'log' ? logScale(lo, hi, range) : timeScale(lo, hi, range);
	});
	let yScale = $derived.by(() => {
		const ys = spec.points.map((p) => p.y);
		if (spec.reference) ys.push(spec.reference.y);
		// Keep whole whiskers on the chart.
		if (showCi) for (const p of spec.points) if (p.ci) ys.push(...p.ci);
		const lo = ys.length ? Math.min(...ys) : 0;
		const hi = ys.length ? Math.max(...ys) : 1;
		return linearScale(lo, hi, [plotH, 0], spec.y.format, Math.max(3, Math.round(plotH / 70)));
	});
	// Left margin fits the widest tick label (11px tabular digits, ~6.6px
	// each) plus the rotated axis title, so "1,700" never touches the title.
	let labelW = $derived(Math.max(...yScale.ticks.map((t) => t.label.length), 1) * 6.6);
	let margin = $derived({ t: MARGIN_T, r: 20, b: marginB, l: Math.max(64, labelW + 36) });
	let titleX = $derived(-(labelW + 22));
	let plotW = $derived(Math.max(width - margin.l - margin.r, 50));
	// Thin x ticks on narrow screens so labels don't collide.
	let xTicks = $derived.by(() => {
		const ticks = xScale.ticks;
		const max = Math.max(2, Math.floor(plotW / 64));
		const every = Math.ceil(ticks.length / max);
		return ticks.filter((_, i) => i % every === 0);
	});

	type Placed = ScatterPoint & {
		px: number;
		py: number;
		ciPx?: [number, number];
		tiePy?: number;
	};
	// Draw order: muted, then frontier, then pinned — later paints on top.
	let placed = $derived.by<Placed[]>(() => {
		const rank = (p: ScatterPoint) => (p.pinned ? 3 : p.frontier ? 2 : p.tied ? 1 : 0);
		return spec.points
			.map((p) => ({
				...p,
				px: xScale(p.x),
				py: yScale(p.y),
				ciPx: p.ci ? ([yScale(p.ci[0]), yScale(p.ci[1])] as [number, number]) : undefined,
				tiePy: p.tieY !== undefined ? yScale(p.tieY) : undefined
			}))
			.sort((a, b) => rank(a) - rank(b));
	});
	let byId = $derived(new Map(placed.map((p) => [p.id, p])));
	let frontierPath = $derived(
		stepPath(spec.frontier.map(([x, y]) => [xScale(x), yScale(y)] as [number, number]))
	);
	let active = $derived(byId.get(hovered ?? highlight ?? '') ?? null);

	let svg: SVGSVGElement;
	function nearest(e: PointerEvent): Placed | null {
		const box = svg.getBoundingClientRect();
		const mx = e.clientX - box.left - margin.l;
		const my = e.clientY - box.top - margin.t;
		let best: Placed | null = null;
		let bestD = HIT_RADIUS * HIT_RADIUS;
		// Topmost first, so overlapping points resolve to the one drawn on top.
		for (let i = placed.length - 1; i >= 0; i--) {
			const p = placed[i];
			const d = (p.px - mx) ** 2 + (p.py - my) ** 2;
			if (d < bestD) {
				best = p;
				bestD = d;
			}
		}
		return best;
	}
	// The tooltip holds a link and the pin button, so it must survive the
	// pointer moving from the point onto it, possibly across other points.
	// Switching or hiding is instant, except while the pointer heads toward
	// the open tooltip: then it waits a moment (hover intent), cancelled if
	// the pointer reaches the tooltip.
	let tipEl: HTMLDivElement | undefined = $state();
	let tipHeld = false;
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	let last: { x: number; y: number } | null = null;
	function holdTip() {
		tipHeld = true;
		clearTimeout(hideTimer);
	}
	/**
	 * Whether the pointer's last step points into the tooltip: the step's
	 * direction falls between the directions to the tooltip's corners.
	 */
	function headingToTip(e: PointerEvent): boolean {
		if (!tipEl || !last) return false;
		const dx = e.clientX - last.x;
		const dy = e.clientY - last.y;
		if (dx === 0 && dy === 0) return false;
		const box = tipEl.getBoundingClientRect();
		if (
			e.clientX >= box.left &&
			e.clientX <= box.right &&
			e.clientY >= box.top &&
			e.clientY <= box.bottom
		)
			return true;
		// Signed angle from the step to each corner.
		const angles = [
			[box.left, box.top],
			[box.right, box.top],
			[box.left, box.bottom],
			[box.right, box.bottom]
		].map(([cx, cy]) => {
			const vx = cx - e.clientX;
			const vy = cy - e.clientY;
			return Math.atan2(dx * vy - dy * vx, dx * vx + dy * vy);
		});
		return Math.min(...angles) <= 0 && Math.max(...angles) >= 0;
	}
	function show(id: string | null, e?: PointerEvent) {
		clearTimeout(hideTimer);
		if (id === hovered) return;
		if (hovered == null || !e || !headingToTip(e)) {
			hovered = id;
			return;
		}
		hideTimer = setTimeout(
			() => {
				if (!tipHeld) hovered = id;
			},
			id ? 150 : 300
		);
	}
	function onMove(e: PointerEvent) {
		show(nearest(e)?.id ?? null, e);
		last = { x: e.clientX, y: e.clientY };
	}
	function onClick(e: MouseEvent) {
		const p = nearest(e as PointerEvent);
		if (p) pinnedModels.toggle(p.id);
	}

	// Tooltip placement: above-right of the point, flipped to stay inside.
	let tipLeft = $derived(active ? margin.l + active.px : 0);
	let tipTop = $derived(active ? margin.t + active.py : 0);
	let tipFlipX = $derived(active ? tipLeft > width - 240 : false);
	let tipBelow = $derived(active ? tipTop < 130 : false);

	let ariaLabel = $derived(
		`${spec.y.title} vs. ${spec.x.title.toLowerCase()} for ${spec.points.length} models; ` +
			`${spec.points.filter((p) => p.frontier).length} on the frontier, listed beside the chart.`
	);
</script>

<div class="scatter" bind:clientWidth={width} style:height="{height}px" style:--frontier={color}>
	<!-- Pointer-only shortcut: hover for the tooltip, click to pin. Keyboard
	     and screen-reader users pin from the table and reach models through
	     the frontier side panel's links; the svg itself is a labelled image. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
	<svg
		bind:this={svg}
		{width}
		{height}
		role="img"
		aria-label={ariaLabel}
		class:pointing={hovered != null}
		onpointermove={onMove}
		onpointerleave={(e) => {
			show(null, e);
			last = null;
		}}
		onclick={onClick}
	>
		<g transform="translate({margin.l},{margin.t})">
			<!-- Gridlines + tick labels -->
			{#each yScale.ticks as t (t.value)}
				<line class="grid" x1="0" x2={plotW} y1={yScale(t.value)} y2={yScale(t.value)} />
				<text class="tick" x="-8" y={yScale(t.value)} text-anchor="end" dominant-baseline="middle"
					>{t.label}</text
				>
			{/each}
			{#each xTicks as t (t.value)}
				<line class="grid" x1={xScale(t.value)} x2={xScale(t.value)} y1="0" y2={plotH} />
				<text class="tick" x={xScale(t.value)} y={plotH + 18} text-anchor="middle">{t.label}</text>
			{/each}
			<line class="axis" x1="0" x2={plotW} y1={plotH} y2={plotH} />

			<!-- Axis titles -->
			<text class="title" x={plotW / 2} y={plotH + 38} text-anchor="middle">{spec.x.title}</text>
			{#if spec.x.subtitle}
				<text class="subtitle" x={plotW / 2} y={plotH + 55} text-anchor="middle"
					>{spec.x.subtitle}</text
				>
			{/if}
			<text
				class="title"
				transform="translate({titleX},{plotH / 2}) rotate(-90)"
				text-anchor="middle"
				dominant-baseline="middle">{spec.y.title}</text
			>

			{#if spec.reference}
				{@const ry = yScale(spec.reference.y)}
				<line class="reference" x1="0" x2={plotW} y1={ry} y2={ry} />
				<text class="reference-label" x="4" y={ry - 5}>{spec.reference.label}</text>
			{/if}

			<!-- 95% intervals under every point: faint, full strength when the
			     model is hovered or pinned. -->
			{#if showCi}
				{#each placed as p (p.id)}
					{#if p.ciPx}
						<g
							class="ci"
							class:frontier-ci={p.frontier}
							class:strong={p.pinned || p.id === active?.id}
						>
							<line x1={p.px} x2={p.px} y1={p.ciPx[0]} y2={p.ciPx[1]} />
							<line x1={p.px - 3} x2={p.px + 3} y1={p.ciPx[0]} y2={p.ciPx[0]} />
							<line x1={p.px - 3} x2={p.px + 3} y1={p.ciPx[1]} y2={p.ciPx[1]} />
						</g>
					{/if}
				{/each}
			{/if}
			<!-- Muted points under the frontier line, frontier + pinned points over it. -->
			{#each placed as p (p.id)}
				{#if !p.frontier && !p.pinned && !p.tied}
					{@render mark(p)}
				{/if}
			{/each}
			<path class="frontier" d={frontierPath} />
			{#each placed as p (p.id)}
				{#if p.tied && !p.pinned}
					{@render mark(p)}
				{/if}
			{/each}
			{#each placed as p (p.id)}
				{#if p.frontier || p.pinned}
					{@render mark(p)}
				{/if}
			{/each}
			<!-- Pinned: a ring with a small gap around the point plus a name label,
			     in the same blue as the pin button and pinned table rows. -->
			{#each placed as p (p.id)}
				{#if p.pinned}
					<circle class="pin-ring" cx={p.px} cy={p.py} r={R_PINNED + 3.5} />
					<text class="pin-label" x={p.px} y={p.py - 14} text-anchor="middle">{p.label}</text>
				{/if}
			{/each}
			<!-- A hovered tied model: its interval drawn up to the frontier, with a
			     ring where it meets the line (the rule, shown on the data). -->
			{#if active?.tied && active.ciPx && active.tiePy !== undefined}
				<g class="ci strong">
					<line x1={active.px} x2={active.px} y1={active.ciPx[0]} y2={active.ciPx[1]} />
					<line x1={active.px - 4} x2={active.px + 4} y1={active.ciPx[0]} y2={active.ciPx[0]} />
					<line x1={active.px - 4} x2={active.px + 4} y1={active.ciPx[1]} y2={active.ciPx[1]} />
				</g>
				<circle class="tie-meet" cx={active.px} cy={active.tiePy} r="3" />
			{/if}
			{#if active}
				<circle
					class="active-ring"
					cx={active.px}
					cy={active.py}
					r={active.pinned ? R_PINNED + 7 : R + 4}
				/>
			{/if}
		</g>
	</svg>
	{#if active}
		<div
			bind:this={tipEl}
			class="tip chart-tip"
			class:flip-x={tipFlipX}
			class:below={tipBelow}
			style:left="{tipLeft}px"
			style:top="{tipTop}px"
			role="group"
			aria-label={active.label}
			onpointerenter={holdTip}
			onpointerleave={() => {
				tipHeld = false;
				show(null);
			}}
		>
			<strong>{active.label}</strong>
			{#if active.variant}<span class="variant">{active.variant}</span>{/if}
			<dl>
				{#each active.details as [k, v] (k)}
					<dt>{k}</dt>
					<dd>{v}</dd>
				{/each}
			</dl>
			<div class="tip-foot">
				<a href={resolve('/models/[...name=modelName]', { name: modelPath(active.name) })}
					>Open model page →</a
				>
				<!-- Same toggle as clicking the point; shows the pinned state. -->
				<PinButton name={active.id} />
			</div>
		</div>
	{/if}
</div>

{#snippet mark(p: Placed)}
	{@const r = p.pinned ? R_PINNED : R}
	<circle
		class="pt"
		class:muted={!p.frontier && !p.tied}
		class:tied={p.tied}
		class:pinned={p.pinned}
		cx={p.px}
		cy={p.py}
		{r}
	/>
{/snippet}

<style>
	.scatter {
		position: relative;
		width: 100%;
	}
	svg {
		display: block;
		overflow: visible;
		font-family: inherit;
	}
	svg.pointing {
		cursor: pointer;
	}
	.grid {
		stroke: var(--border);
		stroke-width: 1;
	}
	.axis {
		stroke: var(--border-strong);
	}
	.tick {
		font-size: 11px;
		fill: var(--text-muted);
		font-variant-numeric: tabular-nums;
	}
	.title {
		font-size: 13px;
		font-weight: 600;
		fill: var(--ink-strong);
	}
	.subtitle {
		font-size: 11px;
		fill: var(--text-subtle);
	}
	.reference {
		stroke: var(--text-subtle);
		stroke-width: 1.5;
		stroke-dasharray: 6 4;
	}
	.reference-label {
		font-size: 10px;
		fill: var(--text-subtle);
	}
	.frontier {
		fill: none;
		stroke: var(--frontier);
		stroke-width: 2;
	}
	.pt {
		fill: var(--primary);
	}
	.ci {
		stroke: var(--text-subtle);
		stroke-width: 1;
		stroke-opacity: 0.35;
		pointer-events: none;
	}
	.ci.frontier-ci {
		stroke: var(--primary);
	}
	.ci.strong {
		stroke: var(--primary-strong);
		stroke-width: 1.5;
		stroke-opacity: 1;
	}
	/* Off-frontier models: grey, so the blue frontier points and line read
	   first. */
	.pt.muted {
		fill: var(--text-subtle);
		fill-opacity: 0.5;
	}
	/* Tied with the frontier: light blue with a blue outline. */
	.pt.tied {
		fill: var(--primary);
		fill-opacity: 0.35;
		stroke: var(--primary);
		stroke-width: 1.2;
	}
	.pt.pinned {
		fill-opacity: 1;
	}
	.tie-meet {
		fill: var(--surface);
		stroke: var(--primary-strong);
		stroke-width: 1.6;
		pointer-events: none;
	}
	.pin-ring {
		fill: none;
		stroke: var(--primary-strong);
		stroke-width: 2;
		pointer-events: none;
	}
	.pin-label {
		font-size: 11px;
		font-weight: 600;
		fill: var(--primary-strong);
		paint-order: stroke;
		stroke: var(--surface);
		stroke-width: 3px;
	}
	.active-ring {
		fill: none;
		stroke: var(--ink-strong);
		stroke-width: 1.5;
		pointer-events: none;
	}
	/* Shell (position, flips, title) is `.chart-tip` in app.css. */
	.tip {
		max-width: 300px;
	}
	.tip-foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		margin-top: 6px;
		padding-top: 6px;
		border-top: 1px solid var(--border);
		font-size: 11px;
	}
	.variant {
		display: block;
		font-size: 11px;
		color: var(--tint-purple-fg);
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 1px 10px;
		margin: 6px 0 0;
	}
	dt {
		color: var(--tip-label);
	}
	dd {
		margin: 0;
		text-align: right;
		/* "1,608 (1,537–1,727)" stays on one line. */
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
</style>
