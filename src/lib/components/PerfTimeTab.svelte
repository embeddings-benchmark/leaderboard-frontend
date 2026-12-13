<script lang="ts">
	import type { BenchmarkSummary } from '$lib/types';
	import { TIME_FRONTIER_COLOR, performanceOverTimePlot } from '$lib/charts/figures';
	import { experimentLabel, rowId } from '$lib/format';
	import { datedRows, recordSetters } from '$lib/pareto';
	import { fmtScore, scoreFn, scoreOf, type ScoreKey } from '$lib/score';
	import { pinnedModels } from '$lib/stores/pinned.svelte';
	import { score } from '$lib/stores/score.svelte';
	import FrontierChart from './FrontierChart.svelte';

	interface Props {
		summary: BenchmarkSummary;
		scoreKey: ScoreKey;
	}
	let { summary, scoreKey }: Props = $props();
	let spec = $derived(performanceOverTimePlot(summary, pinnedModels.value, scoreKey));
	// Models tied with the frontier (Elo), best first.
	let tiedItems = $derived.by(() => {
		const ids = new Set(spec.points.filter((p) => p.tied).map((p) => p.id));
		return summary.rows
			.filter((r) => ids.has(rowId(r)))
			.sort((a, b) => (scoreOf(b, scoreKey) ?? 0) - (scoreOf(a, scoreKey) ?? 0))
			.map((r) => ({
				id: rowId(r),
				name: r.model.name,
				displayName: r.model.displayName,
				variant: experimentLabel(r.experiments),
				modelType: r.model.modelType,
				detail: fmtScore(scoreOf(r, scoreKey), scoreKey),
				meta: r.model.releaseDate ?? ''
			}));
	});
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
	<FrontierChart
		{spec}
		height={480}
		color={TIME_FRONTIER_COLOR}
		title="New best at release"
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
