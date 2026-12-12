import { SvelteSet } from 'svelte/reactivity';

import type { Chip } from '$lib/components/ActiveFilterStrip.svelte';
import { decodeSet, encodeSet, getParam } from '$lib/url-state';

// Single-facet URL-backed filter — picked SvelteSet + seed/chip/reset/urlValue
// in one bag, plus toggle helpers so a facet instance plugs straight into
// `<FilterFacet>` without per-page wrappers.
export interface FacetFilter {
	readonly urlParam: string;
	/** Read it each time (not once): `replace` swaps in a new set. */
	readonly picked: SvelteSet<string>;
	readonly allSelected: boolean;
	/** Make `values` the pick set in one update. */
	replace(values: Iterable<string>): void;
	/** Seed `picked` from `?urlParam` if present, else from the full universe. */
	seed(): void;
	/** Chip describing the narrowing, or `null` when full universe or empty universe. */
	chip(): Chip | null;
	/** Flip a single value in/out of the pick set. */
	toggle(item: string): void;
	/** Smart toggle-all: if every value is currently picked, clear; otherwise
	 *  restore to the full universe. Matches the "All / Clear" link behavior. */
	toggleAll(): void;
	/** Restore `picked` to the full universe. */
	reset(): void;
	/** Drop picks that are no longer in the current universe (used on
	 *  same-resource refetches that shrink the universe). */
	prune(): void;
	/** Encoded value for `updateUrl`; `null` when no narrowing. */
	urlValue(): string | null;
}

export interface FacetFilterOptions {
	readonly urlParam: string;
	readonly chipKey?: string;
	/** Chip label prefix; rendered as `${chipLabel} · ${size}/${total}`. */
	readonly chipLabel: string;
	/** Reactive accessor — passed as a function so callers in `$derived` track
	 *  the universe via Svelte's dependency mechanism. */
	readonly universe: () => readonly string[];
}

export function createFacetFilter(opts: FacetFilterOptions): FacetFilter {
	// Bulk changes (seed / reset / prune / select all) swap in a new set
	// rather than clear + add one by one: every `add` notifies everything that
	// reads the set (each checkbox, each filtered table), so filling a
	// thousand-language facet value by value froze the page for ~30 s when
	// switching between Multilingual versions. Single toggles still mutate.
	let picked = $state.raw(new SvelteSet<string>());
	const replace = (values: Iterable<string>) => {
		picked = new SvelteSet(values);
	};
	const isOff = () => {
		const u = opts.universe();
		return u.length === 0 || picked.size === u.length;
	};
	const facet: FacetFilter = {
		urlParam: opts.urlParam,
		get picked() {
			return picked;
		},
		replace,
		get allSelected() {
			return picked.size === opts.universe().length;
		},
		seed() {
			// Replace, don't merge. Fixed-universe facets (model type / model
			// modality) are pre-seeded to the full universe at store init so
			// the default state is "everything picked"; without `clear()`
			// here, seeding from a URL like ``?mtypes=a,b`` would union with
			// that pre-seed and silently restore all of `a..e` instead of
			// just `a,b`.
			const raw = getParam(opts.urlParam);
			if (raw !== null) {
				// eslint-disable-next-line svelte/prefer-svelte-reactivity
				const present = new Set(opts.universe());
				replace(decodeSet(raw).filter((v) => present.has(v)));
			} else {
				replace(opts.universe());
			}
		},
		chip() {
			if (isOff()) return null;
			const u = opts.universe();
			return {
				key: opts.chipKey ?? opts.urlParam,
				label: `${opts.chipLabel} · ${picked.size}/${u.length}`,
				clear: () => facet.reset()
			};
		},
		toggle(item) {
			if (picked.has(item)) picked.delete(item);
			else picked.add(item);
		},
		toggleAll() {
			if (facet.allSelected) replace([]);
			else facet.reset();
		},
		reset() {
			replace(opts.universe());
		},
		prune() {
			// eslint-disable-next-line svelte/prefer-svelte-reactivity
			const present = new Set(opts.universe());
			if ([...picked].some((v) => !present.has(v)))
				replace([...picked].filter((v) => present.has(v)));
		},
		urlValue() {
			if (isOff()) return null;
			return encodeSet(picked);
		}
	};
	return facet;
}

// ---------------------------------------------------------------------------
// FacetGroup — multiple facets sharing the same seed/URL-sync/chip lifecycle.
// Eliminates the `filtersSeeded` flag, the per-facet `updateUrl({...})`
// object, the chip-loop, and the bulk-reset that every catalog route hand-
// rolls.
// ---------------------------------------------------------------------------

export interface FacetGroup {
	readonly seeded: boolean;
	/** Seed every facet once, idempotent. Returns `true` if seeding happened
	 *  this call (lets callers gate dependent effects on the flip). */
	seed(): boolean;
	/** `{ [urlParam]: urlValue }` patch ready to spread into `updateUrl`. */
	urlPatch(): Record<string, string | null>;
	/** Non-null chips across all facets, in declaration order. */
	chips(): Chip[];
	/** Reset every facet to its full universe. */
	resetAll(): void;
}

export function createFacetGroup(facets: readonly FacetFilter[]): FacetGroup {
	// $state so the seeded flag is reactive — consumers that gate effects on
	// `if (group.seeded)` re-run when it flips.
	let seeded = $state(false);
	return {
		get seeded() {
			return seeded;
		},
		seed() {
			if (seeded) return false;
			seeded = true;
			for (const f of facets) f.seed();
			return true;
		},
		urlPatch() {
			const patch: Record<string, string | null> = {};
			for (const f of facets) patch[f.urlParam] = f.urlValue();
			return patch;
		},
		chips() {
			const out: Chip[] = [];
			for (const f of facets) {
				const c = f.chip();
				if (c) out.push(c);
			}
			return out;
		},
		resetAll() {
			for (const f of facets) f.reset();
		}
	};
}
