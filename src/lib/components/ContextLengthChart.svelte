<script lang="ts">
	// Score by context length for /compare: one line per model over
	// LongEmbed's fixed-length splits (log-spaced x), with a star on each
	// curve at the model's max tokens, where it is expected to drop. Plain
	// SVG + CSS tokens, so light/dark needs no wiring. Hover (or focus + arrow
	// keys) reads out every model at one length; a visually hidden table
	// carries the values for screen readers.
	import ChartTip from './ChartTip.svelte';

	interface Line {
		id: string;
		label: string;
		color: string;
		values: (number | null)[];
		maxTokens?: number | null;
	}
	interface Props {
		lengths: number[];
		lines: Line[];
		/** Metric of the scores, shown in grey under the y-axis title. */
		metric?: string;
		height?: number;
		ariaLabel: string;
	}
	let { lengths, lines, metric, height = 300, ariaLabel }: Props = $props();

	const M = { t: 14, r: 18, b: 46, l: 58 };
	let width = $state(720);
	let plotW = $derived(Math.max(width - M.l - M.r, 60));
	let plotH = $derived(Math.max(height - M.t - M.b, 60));

	// Lengths double each step, so spacing them evenly is a log2 axis.
	let lo = $derived(Math.log2(lengths[0] ?? 1));
	let hi = $derived(Math.log2(lengths[lengths.length - 1] ?? 2));
	let x = $derived((len: number) => ((Math.log2(len) - lo) / (hi - lo || 1)) * plotW);
	let y = $derived((v: number) => plotH - (v / 100) * plotH);
	const yTicks = [0, 25, 50, 75, 100];
	const fmtLen = (n: number) => (n >= 1024 ? `${n / 1024}k` : String(n));

	// Hovered / focused length index.
	let at = $state<number | null>(null);
	function onMove(e: PointerEvent) {
		const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
		const px = e.clientX - box.left - M.l;
		let best = 0;
		for (let i = 1; i < lengths.length; i++) {
			if (Math.abs(x(lengths[i]) - px) < Math.abs(x(lengths[best]) - px)) best = i;
		}
		at = best;
	}
	function onKey(e: KeyboardEvent) {
		const last = lengths.length - 1;
		const cur = at ?? 0;
		const next =
			e.key === 'ArrowRight' || e.key === 'ArrowUp'
				? Math.min(last, cur + 1)
				: e.key === 'ArrowLeft' || e.key === 'ArrowDown'
					? Math.max(0, cur - 1)
					: e.key === 'Home'
						? 0
						: e.key === 'End'
							? last
							: null;
		if (next === null) return;
		e.preventDefault();
		at = next;
	}
	function valueText(i: number): string {
		const len = lengths[i];
		if (len === undefined) return '';
		const parts = lines.map((l) => {
			const v = l.values[i];
			return `${l.label} ${v === null ? 'no score' : v.toFixed(1)}`;
		});
		return `${len.toLocaleString()} tokens: ${parts.join(', ')}`;
	}
	let tipTop = $derived.by(() => {
		if (at === null) return 0;
		const vs = lines.map((l) => l.values[at!]).filter((v): v is number => v !== null);
		return M.t + y(vs.length ? Math.max(...vs) : 50);
	});

	function path(values: (number | null)[]): string {
		let d = '';
		let pen = false;
		values.forEach((v, i) => {
			if (v === null) {
				pen = false;
				return;
			}
			d += `${pen ? 'L' : 'M'}${x(lengths[i])},${y(v)}`;
			pen = true;
		});
		return d;
	}
	// A star on each curve at the model's max tokens, interpolated on the
	// log axis between the two nearest measured lengths.
	function valueAt(values: (number | null)[], len: number): number | null {
		const t = Math.log2(len);
		for (let i = 0; i < lengths.length; i++) {
			const v = values[i];
			if (lengths[i] === len) return v;
			if (i > 0 && lengths[i - 1] < len && len < lengths[i]) {
				const u = values[i - 1];
				if (u === null || v === null) return null;
				const f =
					(t - Math.log2(lengths[i - 1])) / (Math.log2(lengths[i]) - Math.log2(lengths[i - 1]));
				return u + f * (v - u);
			}
		}
		return null;
	}
	let markers = $derived(
		lines.flatMap((l) => {
			const len = l.maxTokens;
			if (!len || len < lengths[0] || len > lengths[lengths.length - 1]) return [];
			const v = valueAt(l.values, len);
			return v === null ? [] : [{ ...l, len, v }];
		})
	);
	// Five-point star centred on the origin, outer radius 7.
	const STAR = Array.from({ length: 10 }, (_, i) => {
		const r = i % 2 ? 3 : 7;
		const a = (Math.PI / 5) * i - Math.PI / 2;
		return `${(r * Math.cos(a)).toFixed(2)},${(r * Math.sin(a)).toFixed(2)}`;
	}).join(' ');
</script>

<div class="ctx" bind:clientWidth={width}>
	<!-- A slider over the lengths: arrow keys move it, and the value text
	     reads every model's score there. The full values are also in the
	     hidden table below. -->
	<svg
		{width}
		{height}
		role="slider"
		aria-label={ariaLabel}
		aria-valuemin={0}
		aria-valuemax={lengths.length - 1}
		aria-valuenow={at ?? 0}
		aria-valuetext={valueText(at ?? 0)}
		tabindex="0"
		onpointermove={onMove}
		onpointerleave={() => (at = null)}
		onfocus={() => (at ??= 0)}
		onblur={() => (at = null)}
		onkeydown={onKey}
	>
		<g transform="translate({M.l},{M.t})">
			{#each yTicks as t (t)}
				<line class="grid" x1="0" x2={plotW} y1={y(t)} y2={y(t)} />
				<text class="tick" x="-8" y={y(t)} dy="0.32em" text-anchor="end">{t}</text>
			{/each}
			{#each lengths as len (len)}
				<line class="grid" x1={x(len)} x2={x(len)} y1="0" y2={plotH} />
				<text class="tick" x={x(len)} y={plotH + 16} text-anchor="middle">{fmtLen(len)}</text>
			{/each}
			<text class="axis" x={plotW / 2} y={plotH + 38} text-anchor="middle"
				>Context length (tokens)</text
			>
			<text class="axis" transform="translate({-44},{plotH / 2}) rotate(-90)" text-anchor="middle"
				>Score</text
			>
			{#if metric}
				<text
					class="axis-sub"
					transform="translate({-30},{plotH / 2}) rotate(-90)"
					text-anchor="middle">{metric}</text
				>
			{/if}
			{#if at !== null}
				<line class="guide" x1={x(lengths[at])} x2={x(lengths[at])} y1="0" y2={plotH} />
			{/if}
			{#each lines as l (l.id)}
				<g style:--c={l.color}>
					<path class="line" d={path(l.values)} />
					{#each l.values as v, i (lengths[i])}
						{#if v !== null}
							<circle class="pt" cx={x(lengths[i])} cy={y(v)} r={at === i ? 5 : 3.5} />
						{/if}
					{/each}
				</g>
			{/each}
			<!-- Stars last so they sit on top of every line. -->
			{#each markers as m (m.id)}
				<polygon
					class="max-tokens"
					style:--c={m.color}
					points={STAR}
					transform="translate({x(m.len)},{y(m.v)})"
				/>
			{/each}
		</g>
	</svg>
	{#if at !== null}
		{@const left = M.l + x(lengths[at])}
		<ChartTip
			{left}
			top={tipTop}
			flipX={left > width - 320}
			below={tipTop < 120}
			title="{lengths[at].toLocaleString()} tokens"
			sub={metric}
			extraTitle="Max tokens"
			rows={lines.map((l) => ({
				color: l.color,
				label: l.label,
				value: l.values[at!] === null ? 'no score' : l.values[at!]!.toFixed(1),
				muted: l.values[at!] === null,
				extra: l.maxTokens ? l.maxTokens.toLocaleString() : '—'
			}))}
		/>
	{/if}
	<!-- A table ignores .sr-only's 1px box, so the wrapper hides it
	     (it widened the page). -->
	<div class="sr-only">
		<table>
			<caption>{ariaLabel}{metric ? ` (${metric})` : ''}</caption>
			<thead>
				<tr>
					<th scope="col">Context length (tokens)</th>
					{#each lines as l (l.id)}<th scope="col">{l.label}</th>{/each}
				</tr>
			</thead>
			<tbody>
				{#each lengths as len, i (len)}
					<tr>
						<th scope="row">{len.toLocaleString()}</th>
						{#each lines as l (l.id)}<td>{l.values[i] === null ? '—' : l.values[i]!.toFixed(1)}</td
							>{/each}
					</tr>
				{/each}
				<tr>
					<th scope="row">Max tokens</th>
					{#each lines as l (l.id)}<td>{l.maxTokens ? l.maxTokens.toLocaleString() : '—'}</td
						>{/each}
				</tr>
			</tbody>
		</table>
	</div>
</div>

<style>
	.ctx {
		position: relative;
		width: 100%;
		max-width: 760px;
	}
	svg {
		display: block;
		overflow: visible;
		border-radius: 4px;
	}
	svg:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 4px;
	}
	.guide {
		stroke: var(--text-subtle);
		stroke-dasharray: 3 3;
		pointer-events: none;
	}
	.axis-sub {
		font-size: 11px;
		fill: var(--text-subtle);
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
	.line {
		fill: none;
		stroke: var(--c);
		stroke-width: 2;
	}
	.pt {
		fill: var(--c);
		stroke: var(--surface);
		stroke-width: 1.5;
	}
	.max-tokens {
		fill: var(--c);
		stroke: var(--surface);
		stroke-width: 1.5;
	}
</style>
