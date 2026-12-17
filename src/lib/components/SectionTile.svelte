<script lang="ts">
	// One home-page section (Language, Modality, …) as a tile: two featured
	// benchmarks (description, counts, modalities), picked at random on each
	// visit (a grey shuffle mark by the cards says so), and the others as
	// links. "Show all" grows the tile in place (same column)
	// to list every benchmark.
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import ChevronDown from 'lucide-svelte/icons/chevron-down';
	import Shuffle from 'lucide-svelte/icons/shuffle';
	import { fmtCompact, slug, sortModalities } from '$lib/format';
	import { isBenchmark, type Benchmark, type MenuEntry } from '$lib/types';
	import MarkdownText from './MarkdownText.svelte';
	import ModalityIcon from './ModalityIcon.svelte';

	interface Props {
		entry: MenuEntry;
	}
	let { entry }: Props = $props();

	const SPOTLIGHTS = 2;
	const LINKS = 7;

	// Only direct-child benchmarks; nested MenuEntries are ignored.
	let benchmarks = $derived(entry.children.filter(isBenchmark) as Benchmark[]);
	let expanded = $state(false);

	// The prerendered page shows the first benchmarks; the random pick lands
	// after mount (fading in) so hydration matches.
	let seed = $state<number | null>(null);
	onMount(() => {
		seed = Math.floor(Math.random() * 2 ** 32);
	});

	// Small seeded shuffle (mulberry32): one stable pick per visit.
	function shuffled<T>(items: readonly T[], s: number): T[] {
		let a = s;
		const rand = () => {
			a = (a + 0x6d2b79f5) | 0;
			let t = Math.imul(a ^ (a >>> 15), 1 | a);
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
		const out = [...items];
		for (let i = out.length - 1; i > 0; i--) {
			const j = Math.floor(rand() * (i + 1));
			[out[i], out[j]] = [out[j], out[i]];
		}
		return out;
	}

	// Prefer benchmarks with results to show.
	let pool = $derived.by(() => {
		const withModels = benchmarks.filter((b) => (b.numModels ?? 0) > 0);
		return withModels.length >= SPOTLIGHTS ? withModels : benchmarks;
	});
	let picks = $derived((seed === null ? pool : shuffled(pool, seed)).slice(0, SPOTLIGHTS));
	let others = $derived(benchmarks.filter((b) => !picks.includes(b)));
	let bodyId = $derived(`section-${slug(entry.name)}`);
</script>

<section class="tile panel" data-section={entry.name.toLowerCase()}>
	<header class="head">
		<div class="titles">
			<h2>{entry.name} <span class="count">{benchmarks.length}</span></h2>
			{#if entry.description}<p class="desc">{entry.description}</p>{/if}
		</div>
		{#if benchmarks.length > SPOTLIGHTS}
			<button
				type="button"
				class="toggle"
				aria-expanded={expanded}
				aria-controls={bodyId}
				onclick={() => (expanded = !expanded)}
			>
				{expanded ? 'Collapse' : `Show all ${benchmarks.length}`}
				<ChevronDown class="chev {expanded ? 'up' : ''}" size={16} aria-hidden="true" />
			</button>
		{/if}
	</header>

	<div class="body" id={bodyId}>
		{#if expanded}
			<ul class="all">
				{#each benchmarks as b (b.name)}
					<li>
						<a href={resolve('/benchmark/[name]', { name: slug(b.name) })}>
							<span class="all-name">{b.displayName}</span>
							<span class="meta"
								>{fmtCompact(b.numModels ?? 0)} models · {b.tasks.length} tasks</span
							>
						</a>
					</li>
				{/each}
			</ul>
		{:else}
			<div class="featured">
				<!-- Not a control: marks the pair as a random pick (new on each visit). -->
				<span class="random-mark" title="Picked at random on each visit">
					<Shuffle size={14} aria-hidden="true" />
					<span class="sr-only">Two benchmarks picked at random</span>
				</span>
				<div class="spots" class:ready={seed !== null}>
					{#each picks as b (b.name)}
						<a class="spot" href={resolve('/benchmark/[name]', { name: slug(b.name) })}>
							<span class="spot-name">{b.displayName}</span>
							{#if b.description}
								<span class="spot-desc"><MarkdownText text={b.description} /></span>
							{/if}
							<span class="meta"
								><b>{fmtCompact(b.numModels ?? 0)}</b> models · <b>{b.tasks.length}</b> tasks</span
							>
							{#if b.modalities?.length}
								<span class="mods">
									{#each sortModalities(b.modalities) as mod (mod)}
										<span class="badge modality-tint" data-modality={mod}>
											<ModalityIcon modality={mod} size={12} />
											<span>{mod}</span>
										</span>
									{/each}
								</span>
							{/if}
						</a>
					{/each}
				</div>
			</div>
			{#if others.length > 0}
				<div class="also">
					<span class="eyebrow muted">Also in {entry.name}</span>
					<ul class="also-links">
						{#each others.slice(0, LINKS) as b (b.name)}
							<li>
								<a class="pill-link" href={resolve('/benchmark/[name]', { name: slug(b.name) })}
									>{b.displayName}</a
								>
							</li>
						{/each}
						{#if others.length > LINKS}
							<li>
								<button type="button" class="more" onclick={() => (expanded = true)}
									>+{others.length - LINKS} more</button
								>
							</li>
						{/if}
					</ul>
				</div>
			{/if}
		{/if}
	</div>
</section>

<style>
	.tile {
		--sec-tint: var(--tint-blue);
		--sec-fg: var(--tint-blue-fg);
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 20px 22px;
		min-width: 0;
	}
	.tile[data-section='language'] {
		--sec-tint: var(--tint-teal);
		--sec-fg: var(--tint-teal-fg);
	}
	.tile[data-section='modality'] {
		--sec-tint: var(--tint-purple);
		--sec-fg: var(--tint-purple-fg);
	}
	.tile[data-section='domain'] {
		--sec-tint: var(--tint-amber);
		--sec-fg: var(--tint-amber-fg);
	}
	.head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}
	.titles {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}
	h2 {
		margin: 0;
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 19px;
		font-weight: 700;
		color: var(--ink-strong);
	}
	.count {
		padding: 1px 8px;
		border-radius: 999px;
		background: var(--surface-muted);
		font-size: 12px;
		font-weight: 600;
		color: var(--text-muted);
	}
	.desc {
		margin: 0;
		font-size: 13px;
		line-height: 1.45;
		color: var(--text-muted);
	}
	.toggle {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 4px 6px;
		border: none;
		border-radius: 6px;
		background: none;
		font: inherit;
		font-size: 13px;
		font-weight: 600;
		color: var(--primary-strong);
		white-space: nowrap;
		cursor: pointer;
	}
	.toggle:hover {
		background: var(--primary-soft);
	}
	/* Sits in the gap above the cards' top-right corner, beside the description. */
	.featured {
		position: relative;
	}
	.random-mark {
		position: absolute;
		right: 2px;
		top: -17px;
		display: inline-flex;
		color: var(--text-subtle);
	}
	.toggle:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 1px;
	}
	.toggle :global(.chev) {
		transition: transform 0.15s ease;
	}
	.toggle :global(.chev.up) {
		transform: rotate(180deg);
	}
	.eyebrow {
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--sec-fg);
	}
	.eyebrow.muted {
		color: var(--text-subtle);
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 18px;
	}
	.featured,
	.also {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.spots {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
		opacity: 0;
		transition: opacity 0.15s ease;
	}
	.spots.ready {
		opacity: 1;
	}
	.spot {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
		padding: 14px 16px;
		border: 1px solid color-mix(in srgb, var(--sec-fg) 28%, transparent);
		border-radius: 10px;
		background: color-mix(in srgb, var(--sec-tint) 55%, var(--surface));
		color: inherit;
		text-decoration: none;
		transition: background 0.12s;
	}
	.spot:hover {
		background: color-mix(in srgb, var(--sec-tint) 85%, var(--surface));
	}
	.spot:hover .spot-name {
		color: var(--sec-fg);
	}
	.spot-name {
		font-size: 15px;
		font-weight: 700;
		color: var(--ink-strong);
	}
	.spot-desc {
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--text-muted);
	}
	.meta {
		font-size: 12.5px;
		color: var(--text-muted);
		font-variant-numeric: tabular-nums;
	}
	.meta b {
		color: var(--ink-strong);
	}
	.mods {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: auto;
	}
	.also-links {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.pill-link,
	.all a {
		border: 1px solid var(--link);
		background: color-mix(in srgb, var(--link) 8%, var(--surface));
	}
	.pill-link:hover,
	.all a:hover {
		background: color-mix(in srgb, var(--link) 15%, var(--surface));
	}
	.pill-link {
		display: inline-flex;
		padding: 4px 10px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 500;
		color: var(--text);
		text-decoration: none;
		white-space: nowrap;
	}
	.pill-link:hover {
		color: var(--primary-strong);
	}
	.more {
		padding: 4px 6px;
		border: none;
		background: none;
		font: inherit;
		font-size: 12px;
		font-weight: 600;
		color: var(--text-subtle);
		cursor: pointer;
	}
	.more:hover {
		color: var(--primary-strong);
	}
	.all {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.all a {
		display: flex;
		flex-direction: column;
		gap: 3px;
		height: 100%;
		box-sizing: border-box;
		padding: 11px 14px;
		border-radius: 10px;
		text-decoration: none;
	}
	.all-name {
		font-size: 14px;
		font-weight: 650;
		color: var(--ink-strong);
	}
	@media (max-width: 560px) {
		.spots,
		.all {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
