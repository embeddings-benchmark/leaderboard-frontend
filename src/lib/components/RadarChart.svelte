<script lang="ts">
	// Radar for /compare's task types: one spoke per axis, one polygon per
	// model. The radius starts at `domain[0]`, not 0, so differences between
	// models stay visible; ring labels give the scale. Missing values are
	// left out of a model's polygon (and get no dot). Plain SVG + CSS tokens.
	// Hover (or focus + arrow keys) reads out every model on one spoke; a
	// visually hidden table carries the values for screen readers.
	import ChartTip from './ChartTip.svelte';

	interface Series {
		id: string;
		label: string;
		color: string;
		values: (number | null)[];
	}
	interface Props {
		axes: { key: string; label: string }[];
		series: Series[];
		domain: [number, number];
		rings: number[];
		size?: number;
		ariaLabel: string;
	}
	let { axes, series, domain, rings, size = 460, ariaLabel }: Props = $props();

	// Room around the circle for the axis labels.
	const PAD = 78;
	let R = $derived(size / 2 - PAD);
	let c = $derived(size / 2);
	const angle = (i: number, n: number) => (2 * Math.PI * i) / n - Math.PI / 2;
	let r = $derived((v: number) => (Math.max(0, v - domain[0]) / (domain[1] - domain[0] || 1)) * R);
	let pt = $derived((i: number, v: number) => {
		const a = angle(i, axes.length);
		return [c + r(v) * Math.cos(a), c + r(v) * Math.sin(a)] as const;
	});
	function ring(v: number): string {
		return axes.map((_, i) => pt(i, v).join(',')).join(' ');
	}
	function poly(values: (number | null)[]): string {
		return values
			.map((v, i) => (v === null ? null : pt(i, v).join(',')))
			.filter((p) => p !== null)
			.join(' ');
	}
	function anchor(i: number): 'start' | 'middle' | 'end' {
		const x = Math.cos(angle(i, axes.length));
		return Math.abs(x) < 0.2 ? 'middle' : x > 0 ? 'start' : 'end';
	}

	// Hovered / focused spoke. The SVG scales down on narrow screens, so
	// pointer and tooltip positions convert between pixels and SVG units.
	let at = $state<number | null>(null);
	let shownW = $state(0);
	let scale = $derived(shownW ? shownW / size : 1);
	function onMove(e: PointerEvent) {
		const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
		const dx = (e.clientX - box.left) / scale - c;
		const dy = (e.clientY - box.top) / scale - c;
		if (Math.hypot(dx, dy) < 8) return;
		const n = axes.length;
		const a = Math.atan2(dy, dx) + Math.PI / 2;
		at = (((Math.round((a / (2 * Math.PI)) * n) % n) + n) % n) as number;
	}
	function onKey(e: KeyboardEvent) {
		const n = axes.length;
		const cur = at ?? 0;
		const next =
			e.key === 'ArrowRight' || e.key === 'ArrowDown'
				? (cur + 1) % n
				: e.key === 'ArrowLeft' || e.key === 'ArrowUp'
					? (cur - 1 + n) % n
					: e.key === 'Home'
						? 0
						: e.key === 'End'
							? n - 1
							: null;
		if (next === null) return;
		e.preventDefault();
		at = next;
	}
	const fmt = (v: number | null) => (v === null ? 'no score' : v.toFixed(1));
	function valueText(i: number): string {
		const a = axes[i];
		if (!a) return '';
		return `${a.label}: ${series.map((s) => `${s.label} ${fmt(s.values[i])}`).join(', ')}`;
	}
	let tipPos = $derived.by(() => {
		if (at === null) return null;
		const [x, y] = pt(at, domain[1]);
		return { left: x * scale, top: y * scale, flipX: x > c, below: y < c };
	});
</script>

<div class="radar-wrap" style:max-width="{size}px">
	<!-- A slider over the spokes: arrow keys move it, and the value text reads
     every model's score there. -->
	<svg
		class="radar"
		viewBox="0 0 {size} {size}"
		width={size}
		height={size}
		role="slider"
		aria-label={ariaLabel}
		aria-valuemin={0}
		aria-valuemax={axes.length - 1}
		aria-valuenow={at ?? 0}
		aria-valuetext={valueText(at ?? 0)}
		tabindex="0"
		bind:clientWidth={shownW}
		onpointermove={onMove}
		onpointerleave={() => (at = null)}
		onfocus={() => (at ??= 0)}
		onblur={() => (at = null)}
		onkeydown={onKey}
	>
		{#each rings as v (v)}
			<polygon class="ring" points={ring(v)} />
			<text class="ring-label" x={c + 4} y={c - r(v)} dy="-0.25em">{v}</text>
		{/each}
		{#each axes as a, i (a.key)}
			{@const [x2, y2] = pt(i, domain[1])}
			{@const ang = angle(i, axes.length)}
			<line class="spoke" class:on={at === i} x1={c} y1={c} {x2} {y2} />
			<text
				class="axis-label"
				class:on={at === i}
				x={c + (R + 12) * Math.cos(ang)}
				y={c + (R + 12) * Math.sin(ang)}
				dy="0.32em"
				text-anchor={anchor(i)}>{a.label}</text
			>
		{/each}
		{#each series as s (s.id)}
			<g style:--c={s.color}>
				<polygon class="area" points={poly(s.values)} />
				{#each s.values as v, i (axes[i].key)}
					{#if v !== null}
						{@const [x, y] = pt(i, v)}
						<circle class="pt" cx={x} cy={y} r={at === i ? 5 : 3.5} />
					{/if}
				{/each}
			</g>
		{/each}
	</svg>
	{#if at !== null && tipPos}
		<ChartTip
			left={tipPos.left}
			top={tipPos.top}
			flipX={tipPos.flipX}
			below={tipPos.below}
			title={axes[at].label}
			rows={series.map((s) => ({
				color: s.color,
				label: s.label,
				value: fmt(s.values[at!]),
				muted: s.values[at!] === null
			}))}
		/>
	{/if}
	<!-- A table ignores .sr-only's 1px box, so the wrapper hides it
	     (it widened the page). -->
	<div class="sr-only">
		<table>
			<caption>{ariaLabel}</caption>
			<thead>
				<tr>
					<th scope="col">Task type</th>
					{#each series as s (s.id)}<th scope="col">{s.label}</th>{/each}
				</tr>
			</thead>
			<tbody>
				{#each axes as a, i (a.key)}
					<tr>
						<th scope="row">{a.label}</th>
						{#each series as s (s.id)}<td>{fmt(s.values[i])}</td>{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

<style>
	.radar-wrap {
		position: relative;
		width: 100%;
		margin: 0 auto;
	}
	.radar {
		display: block;
		width: 100%;
		height: auto;
		overflow: visible;
		border-radius: 50%;
	}
	.radar:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}
	.spoke.on {
		stroke: var(--text-subtle);
		stroke-dasharray: 3 3;
	}
	.axis-label.on {
		fill: var(--primary-strong);
	}
	.ring {
		fill: none;
		stroke: var(--border);
	}
	.ring-label {
		font-size: 10.5px;
		fill: var(--text-subtle);
		font-variant-numeric: tabular-nums;
	}
	.spoke {
		stroke: var(--border);
	}
	.axis-label {
		font-size: 12px;
		font-weight: 600;
		fill: var(--text);
	}
	.area {
		fill: none;
		stroke: var(--c);
		stroke-width: 2;
		stroke-linejoin: round;
	}
	.pt {
		fill: var(--c);
		stroke: var(--surface);
		stroke-width: 1.5;
	}
</style>
