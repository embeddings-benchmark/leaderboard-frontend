<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import type { Benchmark } from '$lib/types';
	import { benchmarkLabel, benchmarkVersion, fmtCompact, slug, sortModalities } from '$lib/format';
	import MarkdownText from './MarkdownText.svelte';
	import ModalityIcon from './ModalityIcon.svelte';

	interface Props {
		b: Benchmark;
		/** Display name for a benchmark by exact name, for the newer-version
		 *  note (falls back to this card's own display name). */
		displayNameOf?: (name: string) => string | undefined;
	}
	let { b, displayNameOf }: Props = $props();
	let version = $derived(benchmarkVersion(b.name, b.displayName));
	const label = (name: string) => benchmarkLabel(name, displayNameOf?.(name) ?? b.displayName);
	// Card accent follows the canonical modality priority
	// (`video → audio → image → text`) — the same order the badge row
	// uses below. Previously took `modalities[0]` from the API's
	// alphabetical sort, which meant MVEB (video + audio + image) tinted
	// as audio when video is the more distinctive medium.
	let accentModality = $derived(sortModalities(b.modalities)[0] ?? 'text');
</script>

<a
	class="card card-link card-link-vis accent-rail"
	href={resolve('/benchmark/[name]', { name: slug(b.name) })}
	data-modality={accentModality}
>
	<div class="card-head">
		<div class="card-titles">
			<span class="title card-title" title={b.displayName}
				>{b.displayName}{#if version}<span class="bench-version">{version}</span>{/if}</span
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
	{#if b.newVersion && b.newVersion.length > 0}
		<!-- Outer card is an <a>, so the inline link uses <button> + stopPropagation. -->
		<button
			type="button"
			class="newer-note"
			title="Open {label(b.newVersion[0])}"
			onclick={(e) => {
				e.stopPropagation();
				e.preventDefault();
				goto(resolve('/benchmark/[name]', { name: slug(b.newVersion![0]) }));
			}}
		>
			<span class="newer-label">Newer version:</span>
			{#each b.newVersion as nv (nv)}
				<span class="newer-link">{label(nv)}</span>
			{/each}
		</button>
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
</a>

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
	.newer-note {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 6px;
		padding: 5px 9px;
		background: color-mix(in srgb, var(--primary-soft) 60%, transparent);
		border: 1px solid color-mix(in srgb, var(--primary) 25%, transparent);
		border-radius: 8px;
		font-size: 11px;
		color: var(--primary-strong);
		align-self: flex-start;
		cursor: pointer;
		text-align: left;
		font-family: inherit;
		transition:
			background 0.12s,
			border-color 0.12s;
	}
	.newer-note:hover {
		background: color-mix(in srgb, var(--primary) 18%, var(--surface));
		border-color: var(--primary);
	}
	.newer-note:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
	}
	.newer-label {
		font-size: 12px;
	}
	.newer-link {
		font-size: 12px;
		font-weight: 600;
	}
</style>
