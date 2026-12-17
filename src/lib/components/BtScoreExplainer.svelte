<script lang="ts">
	// How the Elo score is computed: a plain-language walkthrough with a tiny
	// worked example, shown in `ScoreExplainer`'s dialog. The algorithm lives in
	// the API (`mteb/benchmarks/_bradley_terry.py`).
</script>

<div class="bt-score-explainer">
	<p>
		Instead of averaging raw scores (which mixes metrics with different scales), Elo only asks
		<em>who beats whom</em> on each task, and fits a Bradley-Terry model to the results.
	</p>
	<ol>
		<li>
			<strong>Wins per task.</strong> On every task, each pair of models plays one round: the higher score
			wins, equal scores tie (half a win each).
		</li>
		<li>
			<strong>Missing scores.</strong> A pair only plays when both models have a score on that task. A
			missing result contributes no win, loss or draw. Only fully evaluated models receive an Elo rank.
		</li>
		<li>
			<strong>Bradley-Terry fit.</strong> Wins are summed over tasks and a Bradley-Terry model finds the
			strength for each model that best explains all the results, then rescales it to an Elo-style number
			where the average over every model listed is 1000. A model 400 points ahead of another is expected
			to score higher on about 91% of tasks.
		</li>
		<li>
			<strong>Uncertainty.</strong> Shown as the 95% confidence interval, found by bootstrapping: tasks
			are resampled with replacement and the fit repeated. Close ratings with overlapping intervals aren't
			reliably ordered.
		</li>
	</ol>
	<p class="example-title">Example — 3 models, 3 tasks (higher is better)</p>
	<table class="example">
		<thead>
			<tr><th></th><th>Task 1</th><th>Task 2</th><th>Task 3</th><th>Wins</th></tr>
		</thead>
		<tbody>
			<tr><th scope="row">A</th><td>0.80</td><td>0.60</td><td>0.90</td><td>3 of 4</td></tr>
			<tr><th scope="row">B</th><td>0.70</td><td>0.65</td><td>—</td><td>2 of 3</td></tr>
			<tr><th scope="row">C</th><td>0.50</td><td>—</td><td>0.40</td><td>0 of 3</td></tr>
		</tbody>
	</table>
	<p>
		All three models play on Task 1. Only A and B play on Task 2, and only A and C play on Task 3. A
		wins three of its four comparisons. B beats C on Task 1 and A on Task 2. C loses all three
		comparisons.
	</p>
	<p class="note">
		Elo is fitted on the full benchmark (all models and tasks) and doesn't change when you narrow
		the filters; it ranks the visible models by their full-benchmark rating.
	</p>
</div>

<style>
	.bt-score-explainer {
		display: grid;
		gap: 10px;
		max-width: 70ch;
		color: var(--text);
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
	.note {
		color: var(--text-muted);
		font-size: 0.9em;
	}
</style>
