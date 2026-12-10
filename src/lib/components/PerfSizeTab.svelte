<script lang="ts">
	import type { BenchmarkSummary } from '$lib/types';
	import {
		SIZE_FRONTIER_COLOR,
		performanceSizePlot,
		sizeFrontierRows,
		sizeOf
	} from '$lib/charts/figures';
	import { experimentLabel, rowId } from '$lib/format';
	import { fmtActiveParams } from '$lib/pareto';
	import { fmtScore, scoreOf, scoreLabel, type ScoreKey } from '$lib/score';
	import { pinnedModels } from '$lib/stores/pinned.svelte';
	import { score, type SizeAxis } from '$lib/stores/score.svelte';
	import AxisSelect from './AxisSelect.svelte';
	import FrontierChart from './FrontierChart.svelte';

	interface Props {
		summary: BenchmarkSummary;
		scoreKey: ScoreKey;
		scoreOptions: readonly ScoreKey[];
	}
	let { summary, scoreKey, scoreOptions }: Props = $props();

	const SIZE_OPTIONS: { value: SizeAxis; label: string }[] = [
		{ value: 'active', label: 'Active parameters' },
		{ value: 'total', label: 'Total parameters' }
	];
	let sizeAxis = $derived(score.sizeAxis);
	let size = $derived(sizeOf(sizeAxis));
	let yOptions = $derived(scoreOptions.map((k) => ({ value: k, label: scoreLabel(k, summary) })));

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
	<div class="axes">
		<AxisSelect
			label="Y axis"
			value={scoreKey}
			options={yOptions}
			onChange={(v) => (score.key = v)}
		/>
		<AxisSelect
			label="X axis"
			value={sizeAxis}
			options={SIZE_OPTIONS}
			onChange={(v) => (score.sizeAxis = v)}
		/>
	</div>
	<FrontierChart
		{spec}
		height={540}
		color={SIZE_FRONTIER_COLOR}
		{note}
		title="Pareto optimal"
		{items}
	/>
</div>

<style>
	.wrap {
		padding-top: 8px;
	}
	.axes {
		display: flex;
		flex-wrap: wrap;
		gap: 8px 20px;
		margin-bottom: 10px;
	}
</style>
