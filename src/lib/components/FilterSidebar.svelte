<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import ChevronLeft from 'lucide-svelte/icons/chevron-left';
	import ListFilter from 'lucide-svelte/icons/list-filter';
	import FilterContent from './FilterContent.svelte';

	interface Props {
		hideScope?: boolean;
		flatModel?: boolean;
		/** Zero-shot is benchmark-scoped; /models hides it. */
		hideZeroShot?: boolean;
		/** Experiment variants only exist on benchmark rows; /models hides it. */
		hideExperiments?: boolean;
		/** Inline Language facet — only /models passes these. */
		languageOptions?: string[];
		languagesPicked?: Set<string>;
		onToggleLanguage?: (l: string) => void;
		onToggleAllLanguages?: () => void;
		onResetLanguages?: () => void;
		/** When provided, replaces FilterContent — used by /benchmarks. */
		children?: Snippet;
	}
	let {
		hideScope = false,
		flatModel = false,
		hideZeroShot = false,
		hideExperiments = false,
		languageOptions,
		languagesPicked,
		onToggleLanguage,
		onToggleAllLanguages,
		onResetLanguages,
		children
	}: Props = $props();

	// Folded by default so the content gets the full width; the folded
	// toggle is a labelled "Filters" button. Opening it sticks for the browser
	// session (every page with filters), read after hydration because the
	// prerendered HTML is always folded.
	const OPEN_KEY = 'filters-open';
	let collapsed = $state(true);
	let animate = $state(false);
	onMount(() => {
		try {
			collapsed = sessionStorage.getItem(OPEN_KEY) !== '1';
		} catch {
			// Storage blocked: stay folded.
		}
		// Restoring the open state shouldn't play the slide-in.
		requestAnimationFrame(() => (animate = true));
	});
	function toggle() {
		collapsed = !collapsed;
		try {
			sessionStorage.setItem(OPEN_KEY, collapsed ? '0' : '1');
		} catch {
			// Storage blocked: the choice just doesn't persist.
		}
	}
</script>

<aside class="sidebar" class:collapsed class:no-anim={!animate} aria-label="Filters">
	<button
		type="button"
		class="sidebar-toggle"
		onclick={toggle}
		aria-expanded={!collapsed}
		title={collapsed ? 'Show filters' : 'Hide filters'}
	>
		{#if collapsed}
			<ListFilter size={16} strokeWidth={2.2} aria-hidden="true" />
			<span>Filters</span>
		{:else}
			<ChevronLeft class="chev open" size={16} strokeWidth={2.4} aria-hidden="true" />
			<span class="toggle-label">Filters</span>
		{/if}
	</button>

	{#if !collapsed}
		{#if children}
			<div class="filters">{@render children()}</div>
		{:else}
			<FilterContent
				{hideScope}
				{flatModel}
				{hideZeroShot}
				{hideExperiments}
				{languageOptions}
				{languagesPicked}
				{onToggleLanguage}
				{onToggleAllLanguages}
				{onResetLanguages}
			/>
		{/if}
	{/if}
</aside>
