<script lang="ts">
	// "On this page" list beside a long page, like the mteb docs: a sticky
	// column of links to the page's sections, the one in view marked on the
	// rail. Sections are the `h2[data-toc][id]` headings inside `root`, read
	// from the DOM, so sections a page doesn't render drop out by themselves.
	import { onMount } from 'svelte';

	interface Props {
		/** The element holding the headings. */
		root: HTMLElement | undefined;
	}
	let { root }: Props = $props();

	type Entry = { id: string; label: string };
	let entries = $state<Entry[]>([]);
	let current = $state<string | null>(null);

	function collect() {
		if (!root) return;
		const next = [...root.querySelectorAll<HTMLElement>('h2[data-toc][id]')].map((h) => ({
			id: h.id,
			label: h.dataset.toc || h.textContent?.trim() || h.id
		}));
		// Only reassign on a real change, so the MutationObserver doesn't loop.
		if (next.map((e) => e.id + e.label).join() !== entries.map((e) => e.id + e.label).join()) {
			entries = next;
		}
		update();
	}

	// The section in view: the last heading above a line a little below the
	// sticky site header.
	function update() {
		if (!root || entries.length === 0) return;
		const offset =
			parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-offset')) ||
			56;
		let id = entries[0].id;
		for (const e of entries) {
			const el = document.getElementById(e.id);
			if (el && el.getBoundingClientRect().top <= offset + 80) id = e.id;
		}
		// At the very bottom the last sections can't reach the line; mark the last.
		if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
			id = entries[entries.length - 1].id;
		}
		current = id;
	}

	onMount(() => {
		let frame = 0;
		const onScroll = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(update);
		};
		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('resize', onScroll);
		return () => {
			cancelAnimationFrame(frame);
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('resize', onScroll);
		};
	});

	// Re-read the headings when the page adds or removes sections.
	$effect(() => {
		const el = root;
		if (!el) return;
		collect();
		const mo = new MutationObserver(() => collect());
		mo.observe(el, { childList: true, subtree: true });
		return () => mo.disconnect();
	});

	function go(e: MouseEvent, id: string) {
		const el = document.getElementById(id);
		if (!el) return;
		e.preventDefault();
		el.scrollIntoView({
			behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
			block: 'start'
		});
		// Keep the hash out of the URL: the page's state lives in the query.
		current = id;
	}
</script>

{#if entries.length > 1}
	<nav class="on-this-page" aria-label="On this page">
		<div class="otp-title">On this page</div>
		<ul>
			{#each entries as e (e.id)}
				<li>
					<a
						href="#{e.id}"
						class:current={current === e.id}
						aria-current={current === e.id ? 'location' : undefined}
						onclick={(ev) => go(ev, e.id)}>{e.label}</a
					>
				</li>
			{/each}
		</ul>
	</nav>
{/if}

<style>
	.on-this-page {
		position: sticky;
		top: calc(var(--header-offset, 56px) + 24px);
	}
	.otp-title {
		margin-bottom: 8px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--text-subtle);
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
		border-left: 1px solid var(--border);
	}
	a {
		display: block;
		margin-left: -1px;
		padding: 4px 0 4px 12px;
		border-left: 2px solid transparent;
		font-size: 13px;
		line-height: 1.35;
		color: var(--text-muted);
		text-decoration: none;
	}
	a:hover {
		color: var(--text);
	}
	a.current {
		border-left-color: var(--primary);
		color: var(--primary-strong);
		font-weight: 600;
	}
	a:focus-visible {
		outline: 2px solid var(--primary);
		outline-offset: 2px;
		border-radius: 2px;
	}
</style>
