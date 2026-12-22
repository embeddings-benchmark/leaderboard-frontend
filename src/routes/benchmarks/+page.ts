// Fetches the catalog (including off-menu entries) and pre-derives sidebar facets.
import type { PageLoad } from './$types';
import { loadBenchmarks } from '$lib/data/service';
import type { Benchmark } from '$lib/types';
import { isLatestVersion, versionIndex, type VersionIndex } from '$lib/versions';

export const prerender = true;

export interface BenchmarksData {
	/** One entry per benchmark: the latest of each family of versions. */
	all: Benchmark[];
	/** Each family's versions, newest first, by member name. */
	versions: VersionIndex;
	modalities: string[];
	simplifiedTypesPresent: string[];
	domains: string[];
	languages: string[];
}

// Curated order shared with /tasks.
const CURATED = [
	'retrieval',
	'classification',
	'pair-classification',
	'clustering',
	'semantic-similarity'
] as const;

async function deriveBenchmarksData(fetchFn?: typeof fetch): Promise<BenchmarksData> {
	const catalog = await loadBenchmarks(fetchFn);
	const versions = versionIndex(catalog);
	// Older versions have no card of their own: they're on their family's card.
	const list = catalog
		.filter((b) => isLatestVersion(b.name, versions))
		.sort((a, b) => a.displayName.localeCompare(b.displayName));
	const mods = new Set<string>();
	const simpTypes = new Set<string>();
	const doms = new Set<string>();
	// Per-language count → popularity-sorted pills.
	const langCount = new Map<string, number>();
	for (const b of list) {
		if (b.modalities) for (const m of b.modalities) mods.add(m);
		if (b.simplifiedTaskTypes) for (const t of b.simplifiedTaskTypes) simpTypes.add(t);
		if (b.domains) for (const d of b.domains) doms.add(d);
		if (b.languages) for (const l of b.languages) langCount.set(l, (langCount.get(l) ?? 0) + 1);
	}
	return {
		all: list,
		versions,
		modalities: [...mods].sort(),
		simplifiedTypesPresent: [
			...CURATED.filter((t) => simpTypes.has(t)),
			...[...simpTypes].filter((t) => !CURATED.includes(t as never)).sort()
		],
		domains: [...doms].sort(),
		languages: [...langCount.entries()]
			.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
			.map(([l]) => l)
	};
}

export const load: PageLoad = ({ data, fetch }) => {
	return { links: data.links, benchmarks: deriveBenchmarksData(fetch) };
};
