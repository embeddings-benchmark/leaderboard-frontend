<script lang="ts">
	import type { BenchmarkSummary } from '$lib/types';
	import { TIME_FRONTIER_COLOR, performanceOverTimePlot } from '$lib/charts/figures';
	import { experimentLabel, rowId } from '$lib/format';
	import { datedRows, recordSetters } from '$lib/pareto';
	import { fmtScore, scoreFn, scoreOf, scoreLabel, type ScoreKey } from '$lib/score';
	import { pinnedModels } from '$lib/stores/pinned.svelte';
	import { score } from '$lib/stores/score.svelte';
	import AxisSelect from './AxisSelect.svelte';
	import FrontierChart from './FrontierChart.svelte';

	interface Props {
		summary: BenchmarkSummary;
		scoreKey: ScoreKey;
		scoreOptions: readonly ScoreKey[];
	}
	let { summary, scoreKey, scoreOptions }: Props = $props();
	let yOptions = $derived(scoreOptions.map((k) => ({ value: k, label: scoreLabel(k, summary) })));
	let spec = $derived(performanceOverTimePlot(summary, pinnedModels.value, scoreKey));
	// The models where the step line goes up, latest (and best) first.
	let items = $derived(
		recordSetters(datedRows(summary.rows, scoreFn(scoreKey)), scoreFn(scoreKey))
			.toReversed()
			.map((r) => ({
				id: rowId(r),
				name: r.model.name,
				displayName: r.model.displayName,
				variant: experimentLabel(r.experiments),
				modelType: r.model.modelType,
				detail: fmtScore(scoreOf(r, scoreKey), scoreKey),
				meta: r.model.releaseDate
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
	</div>
	<FrontierChart
		{spec}
		height={480}
		color={TIME_FRONTIER_COLOR}
		title="New best at release"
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
