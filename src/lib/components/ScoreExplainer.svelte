<script lang="ts">
	// The score explanation: a dialog (like Cite's) that explains each score in
	// full, with one worked example. Opened from the Summary table's score
	// column `?` via `open()`; the one-line descriptions (its tooltip) live in
	// `$lib/score` (`scoreInfo`).
	import X from 'lucide-svelte/icons/x';
	import type { BenchmarkSummary } from '$lib/types';
	import { scoreInfo, scoreLabel, type ScoreKey } from '$lib/score';
	import BtScoreExplainer from './BtScoreExplainer.svelte';
	import Segmented from './Segmented.svelte';

	interface Props {
		/** The picked score: the dialog opens on it. */
		scoreKey: ScoreKey;
		/** The scores this benchmark offers. */
		scoreOptions: readonly ScoreKey[];
		summary?: Pick<BenchmarkSummary, 'primaryMetric'>;
	}
	let { scoreKey, scoreOptions, summary }: Props = $props();
	const uid = $props.id();

	let dialog = $state<HTMLDialogElement>();
	let shown = $state<ScoreKey>('btScore');
	// The content (with its example tables) only exists while the dialog is open.
	let isOpen = $state(false);
	let options = $derived(scoreOptions.map((k) => ({ value: k, label: scoreLabel(k, summary) })));
	// HUME's `meanTask` is a mean over subsets, not the per-task mean below.
	let meanSubset = $derived(summary?.primaryMetric === 'mean_subset');

	export function open() {
		shown = scoreKey;
		isOpen = true;
		dialog?.showModal();
	}
	// Clicks on the `::backdrop` land on the <dialog> itself.
	function onDialogClick(e: MouseEvent) {
		if (e.target === dialog) dialog?.close();
	}
</script>

{#snippet example(extra: string)}
	<p class="example-title">Example: 3 models, 3 tasks (higher is better)</p>
	<table class="example">
		<thead>
			<tr><th></th><th>Task 1</th><th>Task 2</th><th>Task 3</th><th>{extra}</th></tr>
		</thead>
		<tbody>
			{#if shown === 'borda'}
				<tr><th scope="row">A</th><td>0.80</td><td>0.60</td><td>0.90</td><td>2 + 1 + 2 = 5</td></tr>
				<tr><th scope="row">B</th><td>0.70</td><td>0.65</td><td>—</td><td>1 + 2 + 0 = 3</td></tr>
				<tr><th scope="row">C</th><td>0.50</td><td>—</td><td>0.40</td><td>0 + 0 + 1 = 1</td></tr>
			{:else if shown === 'meanTaskType'}
				<tr
					><th scope="row">A</th><td>0.80</td><td>0.60</td><td>0.90</td><td
						>(0.70 + 0.90) / 2 = 0.80</td
					></tr
				>
				<tr><th scope="row">B</th><td>0.70</td><td>0.65</td><td>—</td><td>no score</td></tr>
				<tr><th scope="row">C</th><td>0.50</td><td>—</td><td>0.40</td><td>no score</td></tr>
			{:else}
				<tr><th scope="row">A</th><td>0.80</td><td>0.60</td><td>0.90</td><td>0.77</td></tr>
				<tr><th scope="row">B</th><td>0.70</td><td>0.65</td><td>—</td><td>no score</td></tr>
				<tr><th scope="row">C</th><td>0.50</td><td>—</td><td>0.40</td><td>no score</td></tr>
			{/if}
		</tbody>
	</table>
{/snippet}

<dialog
	bind:this={dialog}
	class="score-dialog"
	aria-labelledby="{uid}-title"
	onclick={onDialogClick}
	onclose={() => (isOpen = false)}
>
	{#if isOpen}
		<div class="panel-body">
			<header>
				<h2 id="{uid}-title">How models are ranked</h2>
				<button type="button" class="icon-btn" aria-label="Close" onclick={() => dialog?.close()}>
					<X size={16} aria-hidden="true" />
				</button>
			</header>
			{#if options.length > 1}
				<Segmented
					ariaLabel="Score to explain"
					{options}
					value={shown}
					onChange={(v) => (shown = v)}
				/>
			{/if}
			<div class="content">
				<p class="lead">{scoreInfo(shown, summary)}</p>
				{#if shown === 'btScore'}
					<BtScoreExplainer />
				{:else if shown === 'borda'}
					<p>
						Borda also only asks <em>who beats whom</em>, but adds up places instead of fitting a
						rating.
					</p>
					<p>
						<strong>Close to Elo.</strong> Both count the same per-task wins. When every model has a score
						on every task, Elo's fit depends only on each model's total wins, which is exactly its Borda
						count, so the two rank models in the same order. They differ only at the edges: Borda follows
						the filters and leaves out partly evaluated models, while Elo is fitted on the whole benchmark
						and adds a scale (points apart → how often one wins) and a 95% confidence interval.
					</p>
					<ol>
						<li>
							<strong>Points per task.</strong> On every task, a model earns one point for each model
							it beats; tied models share the points. A model without a score on a task earns nothing
							on it.
						</li>
						<li>
							<strong>Summed.</strong> The points are added up over the tasks you can see, so narrowing
							the filters changes the count (unlike Elo).
						</li>
						<li>
							<strong>Missing scores.</strong> A model not evaluated on every visible task shows no count
							and is ranked after those that are.
						</li>
					</ol>
					{@render example('Points')}
					<p>
						A beats both others on Tasks 1 and 3 (2 points each) and only C on Task 2 (1 point). The
						counts grow with the number of models, so they only compare within one table.
					</p>
				{:else if shown === 'meanTask' && meanSubset}
					<p>
						This benchmark scores each task over several subsets (for example languages). The mean
						weighs every task and subset the same.
					</p>
					<p>
						<strong>Limitations.</strong> Easy to understand, but also easy to misread. Subsets whose
						scores spread widely weigh more than ones where every model scores about the same, so one
						large gap can outweigh many small wins. Elo and Borda count who wins, so they don’t have this
						problem.
					</p>
				{:else if shown === 'meanTask'}
					<p>The plain average of the model’s main score on each task.</p>
					<p>
						<strong>Limitations.</strong> Easy to understand, but also easy to misread. Tasks whose scores
						spread widely weigh more than tasks where every model scores about the same, and the mean
						mixes metrics on different scales. So a model can beat another on 9 of 10 tasks by 1 point
						each, lose the tenth by 15 points, and still rank below it (0.6 points lower on average).
						Elo and Borda count who wins each task, so they don’t have this problem.
					</p>
					{@render example('Mean')}
					<p>
						A averages (0.80 + 0.60 + 0.90) / 3 ≈ 0.77. B and C miss a task, so they have no mean
						and are ranked after the models that have one.
					</p>
				{:else}
					<p>
						First the scores are averaged within each task type (Classification, Retrieval, …), then
						those averages are averaged. A type with many tasks counts no more than one with a few.
					</p>
					{@render example('Mean (TaskType)')}
					<p>
						Say Tasks 1 and 2 are retrieval and Task 3 is classification. A’s retrieval average is
						0.70 and its classification 0.90, giving 0.80, more than its Mean (Task) of 0.77 because
						the single classification task now counts for half.
					</p>
					<p>
						<strong>Limitations.</strong> The same as Mean (Task): tasks whose scores spread widely weigh
						more, so a large gap on one task can outweigh wins on many others. On top of that, a type
						with only one or two tasks counts as much as a type with dozens, so a single task can decide
						a large share of the score, and types report different metrics on different scales. Elo and
						Borda count who wins each task, so they don’t have the first problem.
					</p>
				{/if}
			</div>
		</div>
	{/if}
</dialog>

<style>
	.score-dialog {
		width: min(680px, calc(100dvw - 32px));
		padding: 0;
		background: var(--surface);
		color: var(--text);
		border: 1px solid var(--border);
		border-radius: 12px;
		box-shadow: 0 12px 28px rgb(var(--shadow-tint) / 0.22);
	}
	.score-dialog::backdrop {
		background: rgb(var(--shadow-tint) / 0.4);
	}
	.panel-body {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	h2 {
		margin: 0;
		font-size: 15px;
	}
	.icon-btn {
		display: inline-flex;
		padding: 4px;
		background: none;
		border: none;
		border-radius: 4px;
		color: var(--text-muted);
		cursor: pointer;
	}
	.icon-btn:hover {
		background: var(--surface-muted);
		color: var(--text);
	}
	.content {
		display: grid;
		gap: 10px;
		max-height: 65dvh;
		overflow: auto;
		font-size: 14px;
		line-height: 1.5;
	}
	.content p {
		margin: 0;
	}
	.lead {
		color: var(--text-muted);
	}
	ol {
		margin: 0;
		padding-left: 1.2em;
		display: grid;
		gap: 6px;
	}
	.example-title {
		font-weight: 600;
		margin: 4px 0 0;
	}
	.example {
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
		width: max-content;
		max-width: 100%;
	}
	.example th,
	.example td {
		border: 1px solid var(--border);
		padding: 4px 10px;
		text-align: right;
	}
	.example th:first-child {
		text-align: left;
	}
</style>
