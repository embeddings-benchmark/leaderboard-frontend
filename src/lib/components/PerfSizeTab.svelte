<script lang="ts">
	import type { BenchmarkSummary, SummaryRow } from '$lib/types';
	import {
		SIZE_FRONTIER_COLOR,
		performanceSizePlot,
		sizeFrontierRows,
		sizeOf
	} from '$lib/charts/figures';
	import { experimentLabel, rowId } from '$lib/format';
	import { fmtActiveParams } from '$lib/pareto';
	import { fmtScore, scoreOf, type ScoreKey } from '$lib/score';
	import { pinnedModels } from '$lib/stores/pinned.svelte';
	import { score } from '$lib/stores/score.svelte';
	import FrontierChart from './FrontierChart.svelte';

	interface Props {
		summary: BenchmarkSummary;
		scoreKey: ScoreKey;
	}
	let { summary, scoreKey }: Props = $props();

	let sizeAxis = $derived(score.sizeAxis);
	let size = $derived(sizeOf(sizeAxis));

	let spec = $derived(performanceSizePlot(summary, pinnedModels.value, scoreKey, sizeAxis));
	// One frontier spans every model type on the chart, but parameter counts
	// don't capture per-document cost (late-interaction stores many vectors
	// per document; cross-encoders score every query–document pair). Say so
	// when the plotted models mix types, and point at the per-type filter.
	let note = $derived.by(() => {
		const types = [
			...new Set(
				summary.rows
					.filter((r) => size(r) != null && scoreOf(r, scoreKey) != null)
					.map((r) => r.model.modelType)
			)
		].sort();
		if (types.length < 2) return '';
		const list = `${types.slice(0, -1).join(', ')} and ${types[types.length - 1]}`;
		return (
			`Mixes ${list} models. Parameter counts don't capture ` +
			`per-document storage or scoring cost, so filter by model type in the sidebar ` +
			`for a like-for-like frontier.`
		);
	});
	const toItem = (r: SummaryRow) => ({
		id: rowId(r),
		name: r.model.name,
		displayName: r.model.displayName,
		variant: experimentLabel(r.experiments),
		modelType: r.model.modelType,
		detail: fmtScore(scoreOf(r, scoreKey), scoreKey),
		meta: fmtActiveParams(size(r) as number)
	});
	// Models tied with the frontier (Elo), best first.
	let tiedItems = $derived.by(() => {
		const ids = new Set(spec.points.filter((p) => p.tied).map((p) => p.id));
		return summary.rows
			.filter((r) => ids.has(rowId(r)))
			.sort((a, b) => (scoreOf(b, scoreKey) ?? 0) - (scoreOf(a, scoreKey) ?? 0))
			.map(toItem);
	});
	// Same models the frontier line connects, best (largest) first.
	let items = $derived(
		sizeFrontierRows(summary, scoreKey, sizeAxis)
			.toReversed()
			.map((r) => ({
				id: rowId(r),
				name: r.model.name,
				displayName: r.model.displayName,
				variant: experimentLabel(r.experiments),
				modelType: r.model.modelType,
				detail: fmtScore(scoreOf(r, scoreKey), scoreKey),
				meta: fmtActiveParams(size(r) as number)
			}))
	);
</script>

<div class="wrap">
	<FrontierChart
		{spec}
		height={540}
		color={SIZE_FRONTIER_COLOR}
		{note}
		title="Pareto optimal"
		{items}
		{tiedItems}
		showCi={score.showCi && scoreKey === 'btScore'}
	/>
</div>

<style>
	.wrap {
		padding-top: 8px;
	}
</style>
