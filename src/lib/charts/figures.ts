import type { Data, Layout } from 'plotly.js';
import type { BenchmarkSummary } from '$lib/types';
import { rowId } from '$lib/format';
import { datedRows } from '$lib/pareto';
import { primaryMetricLabel } from '$lib/ranking';

const RADAR_LINE_COLORS = ['#EE4266', '#00a6ed', '#ECA72C', '#B42318', '#3CBBB1'];

export interface PlotSpec {
	data: Data[];
	layout: Partial<Layout>;
}

// Frontier line colours, exported so each tab's side panel dots (and the
// size tab's legend swatch) match its chart. The size chart uses the same
// theme green as the openness meter, so it follows light/dark (PlotlyChart
// resolves `var(--token)` trace colours).
export const SIZE_FRONTIER_COLOR = 'var(--tint-green-fg)';
export const TIME_FRONTIER_COLOR = '#1f7a1f';
// Ring on the size chart's frontier bubbles. A mid-luminance pink contrasts
// with both ends of the Blues scale (navy and near-white), which a dark green
// or white ring can't, and is distinct from the orange pin ring. Same hue as
// the table's Pareto tag.
export const FRONTIER_RING_COLOR = '#ec4899';
// Mid-grey reads on both the light and dark plot backgrounds.
export const REFERENCE_COLOR = '#8a94a6';
const PIN_RING = '#ff6f3c';

type ScoredRow = BenchmarkSummary['rows'][number] & { meanTask: number };

/** Highest Mean (Task) among closed-weights rows, or `null` when there are none. */
export function bestProprietaryRow(summary: BenchmarkSummary): ScoredRow | null {
	let best: ScoredRow | null = null;
	for (const r of summary.rows) {
		if (r.model.openWeights || r.meanTask == null) continue;
		if (!best || r.meanTask > best.meanTask) best = r as ScoredRow;
	}
	return best;
}

// Rerankers, BM25 and other models without an embedding have no
// `embeddingDim`. Plotly hides any point whose size is <= 0 (`sizemin` never
// kicks in), so they get a fixed mid-sized diamond instead (mteb#5686).
const NO_EMBEDDING_DIM = 256;

function paramSizeForBubble(embeddingDim: number | null): number {
	// sqrt(dim) clipped at sqrt(4096), then scaled into Plotly's diameter sizing.
	const clipped = Math.min(embeddingDim || NO_EMBEDDING_DIM, 4096);
	return Math.sqrt(clipped);
}

export function performanceSizePlot(
	summary: BenchmarkSummary,
	pinned: ReadonlySet<string> = new Set()
): PlotSpec {
	const rows = summary.rows.filter(
		(r): r is BenchmarkSummary['rows'][number] & { meanTask: number; activeParamsB: number } =>
			r.activeParamsB != null && r.meanTask != null
	);

	// Static/model2vec models are entirely a lookup table, so their reported
	// active-parameter count is legitimately 0 (n_parameters -
	// n_embedding_parameters). A log-scale axis can't place a point at 0, so
	// clamp to 1 param — they still show up, pinned to the left edge.
	const x = rows.map((r) => Math.max(r.activeParamsB * 1e9, 1));
	const y = rows.map((r) => r.meanTask * 100);
	// `embeddingDim` / `maxTokens` are `null` for models whose metadata doesn't
	// pin them down (proprietary models, rerankers, baselines). Coerce here so
	// the bubble/color/hover paths don't blow up on `null.toLocaleString()` etc.
	const sizes = rows.map((r) => paramSizeForBubble(r.embeddingDim));
	const symbols = rows.map((r) => (r.embeddingDim ? 'circle' : 'diamond'));
	const colors = rows.map((r) => Math.log10(Math.max(r.maxTokens ?? 1, 1)));
	const text = rows.map((r) => r.model.displayName);
	const isPinned = rows.map((r) => pinned.has(rowId(r)));
	const isFrontier = rows.map((r) => summary.paretoModels?.has(rowId(r)) ?? false);
	const customdata = rows.map((r, i) => [
		r.maxTokens != null ? r.maxTokens.toLocaleString() : '—',
		r.embeddingDim != null ? r.embeddingDim.toLocaleString() : '—',
		x[i].toLocaleString(),
		r.totalParamsB != null ? (r.totalParamsB * 1e9).toLocaleString() : '—',
		r.rank
	]);

	const maxSizeRef = Math.sqrt(4096) / 40; // matches original: desired max diameter = 40px

	const trace: Data = {
		// Per-point `rowId`s let a side-panel entry find its bubble
		// (`PlotlyChart.hoverPoint`).
		ids: rows.map(rowId),
		x,
		y,
		text,
		mode: 'markers',
		type: 'scatter',
		hovertemplate:
			`<b>%{text}</b><br>${primaryMetricLabel(summary)}: %{y:.2f}<br>` +
			'Active parameters: %{customdata[2]}<br>' +
			'Total parameters: %{customdata[3]}<br>' +
			'Max tokens: %{customdata[0]}<br>Embedding dim: %{customdata[1]}<br>' +
			'Rank: %{customdata[4]}<extra></extra>',
		customdata,
		marker: {
			size: sizes,
			symbol: symbols,
			sizemode: 'diameter',
			sizeref: maxSizeRef,
			sizemin: 4,
			color: colors,
			colorscale: 'Blues',
			cmin: 2,
			cmax: 5,
			showscale: true,
			colorbar: {
				// Font color is inherited from the layout `font.color` that
				// PlotlyChart sets per-theme — no need to hardcode it here.
				title: { text: 'Max Tokens', font: { size: 11 } },
				tickvals: [2, 3, 4, 5],
				ticktext: ['100', '1K', '10K', '100K'],
				tickfont: { size: 11 },
				outlinewidth: 0,
				bordercolor: 'rgba(0,0,0,0)',
				borderwidth: 0,
				thickness: 12,
				ticks: 'outside',
				ticklen: 3,
				tickcolor: 'rgba(0,0,0,0)'
			},
			// Pinned wins over frontier; a pink ring picks frontier models out
			// of dense clusters where their bubbles overlap neighbours.
			line: {
				width: isPinned.map((p, i) => (p ? 3 : isFrontier[i] ? 2 : 0.5)),
				color: isPinned.map((p, i) =>
					p ? PIN_RING : isFrontier[i] ? FRONTIER_RING_COLOR : 'rgba(31,35,41,0.35)'
				)
			}
		}
	};

	// Pareto frontier from `applyFilters` (see `$lib/pareto`), step-after
	// style: each frontier model holds its score until a larger one beats it.
	// Same plain step line as the time chart, but raised above the markers via
	// `zorder` (dense 1–10B clusters would bury it otherwise) and hover-skipped
	// so it never steals a point's tip.
	const frontierIdx = rows
		.map((_, i) => i)
		.filter((i) => isFrontier[i])
		.sort((a, b) => x[a] - x[b]);
	const frontierLine: Data = {
		x: frontierIdx.map((i) => x[i]),
		y: frontierIdx.map((i) => y[i]),
		mode: 'lines',
		type: 'scatter',
		line: { color: SIZE_FRONTIER_COLOR, width: 2, shape: 'hv' },
		hoverinfo: 'skip',
		name: 'Pareto frontier',
		zorder: 1
	};

	// Proprietary models rarely publish a param count, so most can't be placed
	// on the x-axis. A dashed reference line at the best one's score keeps them
	// in the comparison.
	const bestProprietary = bestProprietaryRow(summary);
	const refY = bestProprietary ? bestProprietary.meanTask * 100 : null;

	const layout: Partial<Layout> = {
		xaxis: { title: { text: 'Number of Active Parameters' }, type: 'log' },
		yaxis: { title: { text: `${primaryMetricLabel(summary)} score` } },
		showlegend: false,
		shapes:
			refY == null
				? []
				: [
						{
							type: 'line',
							xref: 'paper',
							x0: 0,
							x1: 1,
							yref: 'y',
							y0: refY,
							y1: refY,
							layer: 'below',
							line: { color: REFERENCE_COLOR, width: 1.5, dash: 'dash' }
						}
					],
		// Font color inherits the per-theme layout font from PlotlyChart.
		annotations:
			refY == null
				? []
				: [
						{
							xref: 'paper',
							x: 0,
							xanchor: 'left',
							yref: 'y',
							y: refY,
							yanchor: 'bottom',
							showarrow: false,
							text: `Best proprietary: ${bestProprietary!.model.displayName} (${refY.toFixed(2)})`,
							font: { size: 10, color: REFERENCE_COLOR }
						}
					]
	};

	return { data: [frontierLine, trace], layout };
}

export function performanceOverTimePlot(
	summary: BenchmarkSummary,
	pinned: ReadonlySet<string> = new Set()
): PlotSpec {
	const points = datedRows(summary.rows);

	const dates = points.map((r) => r.model.releaseDate);
	const scores = points.map((r) => r.meanTask * 100);
	const names = points.map((r) => r.model.displayName);
	const isPinned = points.map((r) => pinned.has(rowId(r)));

	// Pareto frontier (cumulative max), step-after style.
	const frontier: number[] = [];
	let running = -Infinity;
	for (const s of scores) {
		running = Math.max(running, s);
		frontier.push(running);
	}

	const PIN_FILL = '#1f2329';

	const scatter: Data = {
		ids: points.map(rowId),
		x: dates,
		y: scores,
		text: names,
		// Pinned points get a persistent label; others stay name-on-hover.
		customdata: names,
		mode: 'text+markers',
		type: 'scatter',
		hovertemplate: `<b>%{customdata}</b><br>%{x|%Y-%m-%d}<br>${primaryMetricLabel(summary)}: %{y:.2f}<extra></extra>`,
		texttemplate: isPinned.map((p, i) => (p ? names[i] : '')),
		textposition: 'top center',
		textfont: { size: 12, color: PIN_RING },
		marker: {
			size: isPinned.map((p) => (p ? 14 : 9)),
			color: isPinned.map((p) => (p ? PIN_FILL : '#ff6f3c')),
			line: {
				color: isPinned.map((p) => (p ? PIN_RING : '#e85a2a')),
				width: isPinned.map((p) => (p ? 2.5 : 1))
			}
		},
		name: 'Models'
	};
	const frontierLine: Data = {
		x: dates,
		y: frontier,
		mode: 'lines',
		type: 'scatter',
		line: { color: TIME_FRONTIER_COLOR, width: 2, shape: 'hv' },
		hovertemplate: '%{x|%Y-%m-%d}<br>Best so far: %{y:.2f}<extra></extra>',
		name: 'Pareto frontier'
	};

	const layout: Partial<Layout> = {
		xaxis: { title: { text: 'Release Date' }, type: 'date' },
		yaxis: { title: { text: `${primaryMetricLabel(summary)} score` } },
		showlegend: false
	};

	return { data: [frontierLine, scatter], layout };
}

export function radarPlot(summary: BenchmarkSummary): PlotSpec {
	const top = summary.rows.slice(0, 5);
	const taskTypes = summary.taskTypes;
	if (taskTypes.length < 2 || top.length === 0) {
		return { data: [], layout: {} };
	}
	const theta = [...taskTypes, taskTypes[0]];
	const traces: Data[] = top.map((row, i) => {
		const r = taskTypes.map((tt) => (row.scoresByTaskType[tt] ?? 0) * 100);
		return {
			type: 'scatterpolar',
			mode: 'lines',
			name: row.model.displayName,
			r: [...r, r[0]],
			theta,
			line: { color: RADAR_LINE_COLORS[i % RADAR_LINE_COLORS.length], width: 2 },
			fill: 'toself',
			fillcolor: 'rgba(0,0,0,0)'
		};
	});

	const layout: Partial<Layout> = {
		polar: {
			// gridcolor / linecolor are filled in by PlotlyChart from theme
			// tokens — leaving them off here lets the wrapper own the palette.
			radialaxis: {
				visible: true,
				showticklabels: false,
				ticks: ''
			},
			angularaxis: {}
		},
		showlegend: true,
		legend: {
			orientation: 'h',
			y: -0.15,
			yanchor: 'top',
			x: 0.5,
			xanchor: 'center'
		},
		margin: { l: 40, r: 40, t: 30, b: 30 }
	};

	return { data: traces, layout };
}
