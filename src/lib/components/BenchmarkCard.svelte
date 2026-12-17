<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Benchmark } from '$lib/types';
	import { benchmarkVersion, fmtCompact, slug, sortModalities } from '$lib/format';
	import { foldVersions, type BenchmarkVersion } from '$lib/versions';
	import BenchmarkIcon from './BenchmarkIcon.svelte';
	import MarkdownText from './MarkdownText.svelte';
	import ModalityIcon from './ModalityIcon.svelte';

	interface Props {
		/** The latest version; the card opens it. */
		b: Benchmark;
		/** Every version, newest first (`$lib/versions`). Absent or one long:
		 *  no version row, just the version tag by the name. */
		versions?: BenchmarkVersion[];
	}
	let { b, versions = [] }: Props = $props();
	let hasVersions = $derived(versions.length > 1);
	let version = $derived(hasVersions ? null : benchmarkVersion(b));
	// Long lists fold to the newest few behind a "+N more" toggle.
	let expanded = $state(false);
	let folded = $derived(foldVersions(versions));
	let shownVersions = $derived(expanded ? versions : folded.shown);
	// Card accent follows the canonical modality priority
	// (`video → audio → image → text`) — the same order the badge row
	// uses below. Previously took `modalities[0]` from the API's
	// alphabetical sort, which meant MVEB (video + audio + image) tinted
	// as audio when video is the more distinctive medium.
	let accentModality = $derived(sortModalities(b.modalities)[0] ?? 'text');
</script>

<!-- The title link stretches over the whole card (`::after`), so the card
     opens the latest version while the version links sit above it. -->
<article class="card card-link card-link-vis accent-rail" data-modality={accentModality}>
	<div class="card-head">
		<BenchmarkIcon icon={b.icon} lazy />
		<div class="card-titles">
			<a
				class="title card-title card-main"
				href={resolve('/benchmark/[name]', { name: slug(b.name) })}
				title={b.displayName}
				>{b.displayName}{#if version}<span class="bench-version">{version}</span>{/if}</a
			>
		</div>
	</div>
	<p class="card-desc"><MarkdownText text={b.description} /></p>
	<dl class="card-stats">
		<div>
			<dt>Models</dt>
			<dd>{fmtCompact(b.numModels ?? 0)}</dd>
		</div>
		<div>
			<dt>Tasks</dt>
			<dd>{fmtCompact(b.tasks.length)}</dd>
		</div>
		<div>
			<dt>Languages</dt>
			<dd>{fmtCompact(b.languages.length)}</dd>
		</div>
		<div>
			<dt>Task types</dt>
			<dd>{fmtCompact(b.taskTypes.length)}</dd>
		</div>
	</dl>
	{#if hasVersions}
		<div class="versions">
			<span class="versions-label" id="versions-{slug(b.name)}">Versions</span>
			<ul class="version-list" aria-labelledby="versions-{slug(b.name)}">
				{#each shownVersions as v, i (v.name)}
					<li>
						<a
							class="version"
							class:latest={i === 0}
							href={resolve('/benchmark/[name]', { name: slug(v.name) })}
							aria-label="{b.displayName} {v.label}{i === 0 ? ' (latest)' : ''}"
							title={i === 0 ? 'Latest version' : undefined}>{v.label}</a
						>
					</li>
				{/each}
				{#if folded.hidden > 0}
					<li>
						<button
							type="button"
							class="version-toggle"
							aria-expanded={expanded}
							onclick={() => (expanded = !expanded)}
							>{expanded ? 'Show fewer' : `+${folded.hidden} more`}</button
						>
					</li>
				{/if}
			</ul>
		</div>
	{/if}
	{#if b.modalities && b.modalities.length > 0}
		<div class="chip-row">
			{#each sortModalities(b.modalities) as mod (mod)}
				<span class="badge modality-tint" data-modality={mod} title={mod}>
					<ModalityIcon modality={mod} size={12} />
					<span>{mod}</span>
				</span>
			{/each}
		</div>
	{/if}
</article>

<style>
	.card {
		--card-intrinsic: 240px;
	}
	.card[data-modality] {
		--card-accent: var(--modality-tint-fg);
	}
	.card-head {
		display: flex;
		align-items: flex-start;
		gap: 10px;
	}
	.card-titles {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		min-width: 0;
		flex: 1;
	}
	.card-main {
		color: inherit;
		text-decoration: none;
	}
	.card-main::after {
		content: '';
		position: absolute;
		inset: 0;
	}
	.card-main:focus-visible {
		outline: none;
	}
	.card:has(.card-main:focus-visible) {
		outline: 2px solid var(--card-accent, var(--primary));
		outline-offset: 2px;
	}
	.versions {
		display: flex;
		flex-direction: column;
		gap: 5px;
	}
	.versions-label {
		font-size: 10px;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--text-subtle);
		font-weight: 600;
	}
	.version-list {
		display: flex;
		flex-wrap: wrap;
		gap: 5px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* Above the stretched title link. */
	.version,
	.version-toggle {
		position: relative;
		z-index: 1;
		display: inline-flex;
		align-items: center;
		box-sizing: border-box;
		height: 22px;
		padding: 0 8px;
		border: 1px solid var(--border-strong);
		border-radius: 6px;
		background: var(--surface);
		font-family: inherit;
		font-size: 12px;
		font-weight: 600;
		line-height: 1;
		color: var(--text-muted);
		text-decoration: none;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.version.latest {
		background: var(--primary-soft);
		border-color: color-mix(in srgb, var(--primary) 35%, transparent);
		color: var(--primary-strong);
	}
	.version:hover {
		border-color: var(--primary);
		color: var(--primary-strong);
		text-decoration: none;
	}
	.version-toggle {
		border-style: dashed;
		cursor: pointer;
	}
	.version-toggle:hover {
		border-color: var(--primary);
		color: var(--primary-strong);
	}
	.version:focus-visible,
	.version-toggle:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}
</style>
