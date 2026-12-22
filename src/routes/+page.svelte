<script lang="ts">
	import { resolve } from '$app/paths';
	import SectionTile from '$lib/components/SectionTile.svelte';
	import PrimaryLeaderTile from '$lib/components/PrimaryLeaderTile.svelte';
	import ShareMeta from '$lib/components/ShareMeta.svelte';
	import Sponsors from '$lib/components/Sponsors.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<ShareMeta
	title="MTEB Leaderboard: Embedding Model Rankings"
	description="Compare embedding models on the MTEB (Massive Text Embedding Benchmark) leaderboard: rankings for text, image, audio and video embeddings across languages, retrieval and specialised domains."
/>

<main id="main-content" tabindex="-1" class="page">
	<header class="hero">
		<h1>Benchmark Overview</h1>
		<a class="all-link" href={resolve('/benchmarks')}>See all benchmarks →</a>
	</header>

	<section class="primary" aria-label="Featured leaderboards">
		<div class="section-head">
			<span class="eyebrow-chip">Featured</span>
		</div>
		<div class="primary-grid">
			{#await data.primaries}
				{#each [0, 1, 2] as i (i)}
					<div class="prim-skel" aria-busy="true" aria-label="Loading featured leaderboard">
						<div class="skel" style="width: 80px; height: 11px;"></div>
						<div class="skel" style="width: 60%; height: 19px; margin-top: 8px;"></div>
						<div class="skel" style="width: 40%; height: 11px; margin-top: 4px;"></div>
						<div class="prim-skel-rows">
							{#each [0, 1, 2, 3] as r (r)}
								<div class="prim-skel-row">
									<div class="skel" style="width: 64px; height: 18px; border-radius: 999px;"></div>
									<div class="skel" style="flex: 1; height: 14px;"></div>
								</div>
							{/each}
						</div>
					</div>
				{/each}
			{:then primaries}
				{#each primaries as p (p.key)}
					<PrimaryLeaderTile tintKey={p.key} label={p.label} benchmark={p.b} leaders={p.leaders} />
				{/each}
			{:catch}
				<p class="load-error" role="status">
					Couldn't load featured leaderboards. The backend may be unavailable — try refreshing in a
					moment.
				</p>
			{/await}
		</div>
	</section>

	<div class="sections">
		{#await data.menu}
			{#each [0, 1, 2, 3] as i (i)}
				<div class="menu-skel panel" aria-busy="true" aria-label="Loading benchmark sections">
					<div class="skel" style="width: 140px; height: 16px;"></div>
					<div class="skel" style="width: 70%; height: 12px;"></div>
					<div class="menu-skel-grid">
						{#each [0, 1] as r (r)}
							<div class="skel menu-skel-card"></div>
						{/each}
					</div>
				</div>
			{/each}
		{:then menu}
			{#each menu as s (s.name)}
				<SectionTile entry={s} />
			{/each}
		{:catch}
			<p class="load-error" role="status">
				Couldn't load benchmark sections. The backend may be unavailable — try refreshing in a
				moment.
			</p>
		{/await}
	</div>

	<Sponsors />
</main>

<style>
	.page {
		max-width: 1280px;
		margin: 0 auto;
		padding: 28px 28px 64px;
	}
	.hero {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 16px;
		margin: 24px 0 24px;
		flex-wrap: wrap;
	}
	h1 {
		font-size: 32px;
		font-weight: 800;
		letter-spacing: -0.02em;
		margin: 0;
		color: var(--ink-strong);
	}
	.all-link {
		font-weight: 600;
		font-size: 14px;
	}
	.section-head {
		display: flex;
		align-items: baseline;
		gap: 12px;
		margin-bottom: 12px;
		flex-wrap: wrap;
	}
	.eyebrow-chip {
		font-size: 11px;
		font-weight: 800;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--primary-strong);
		padding: 3px 8px;
		background: var(--primary-soft);
		border-radius: 999px;
	}
	.primary {
		margin-bottom: 22px;
	}
	.primary-grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 14px;
	}
	/* Section tiles, 2×2; an expanded tile grows taller in its column. */
	.sections {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
		align-items: start;
		margin-bottom: 28px;
	}
	.prim-skel {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 18px 18px 14px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 14px;
	}
	.prim-skel-rows {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-top: 14px;
	}
	.prim-skel-row {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 4px;
	}
	.menu-skel {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 20px 22px;
	}
	.menu-skel-grid {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 10px;
		margin-top: 8px;
	}
	.menu-skel-card {
		height: 150px;
		border-radius: 10px;
	}
	.load-error {
		grid-column: 1 / -1;
		margin: 8px 0 0;
		padding: 14px 16px;
		font-size: 13px;
		color: var(--text-muted);
		background: var(--surface-muted);
		border: 1px solid var(--border);
		border-radius: 10px;
	}

	@media (max-width: 980px) {
		.primary-grid,
		.sections {
			grid-template-columns: 1fr;
		}
	}
	@media (max-width: 560px) {
		h1 {
			font-size: 24px;
		}
	}
</style>
