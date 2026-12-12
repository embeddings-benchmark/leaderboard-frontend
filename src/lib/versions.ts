// Benchmark versions. The API links a superseded benchmark to the ones that
// replace it (`newVersion`); following those links groups the catalog into
// families (`MTEB(Multilingual, v1)` … `v2.2`), each ordered newest first.
// The catalog shows one card per family (its latest version), and every
// version's page carries a switcher across the family.
import { benchmarkVersion } from './format';
import type { Benchmark } from './types';

export interface BenchmarkVersion {
	/** Exact benchmark name. */
	name: string;
	/** Short tag for it: `v2.1`, or a name when it has no version. */
	label: string;
}

/** Every member's name → its family, newest first. Families of one are left out. */
export type VersionIndex = Record<string, BenchmarkVersion[]>;

type VersionInfo = Pick<Benchmark, 'name' | 'displayName' | 'newVersion'>;

function versionParts(name: string): number[] | null {
	const v = benchmarkVersion(name);
	const m = v && /v(\d+(?:\.\d+)*)$/.exec(v);
	return m ? m[1].split('.').map(Number) : null;
}

// Higher version first; a name without a version sorts after those with one.
function compareVersionsDesc(a: string, b: string): number {
	const pa = versionParts(a);
	const pb = versionParts(b);
	if (!pa || !pb) return Number(!pa) - Number(!pb);
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const d = (pb[i] ?? 0) - (pa[i] ?? 0);
		if (d) return d;
	}
	return 0;
}

export function versionIndex(benches: readonly VersionInfo[]): VersionIndex {
	const byName = new Map(benches.map((b) => [b.name, b]));
	// Links to a benchmark the catalog doesn't have are ignored, so a version
	// whose successor is missing stays the latest.
	const newer = (b: VersionInfo) =>
		(b.newVersion ?? []).filter((n) => n !== b.name && byName.has(n));

	// Families: connected components over the links (union-find).
	const parent = new Map(benches.map((b) => [b.name, b.name]));
	const find = (x: string): string => {
		while (parent.get(x) !== x) {
			const up = parent.get(parent.get(x)!)!;
			parent.set(x, up);
			x = up;
		}
		return x;
	};
	for (const b of benches) for (const n of newer(b)) parent.set(find(b.name), find(n));
	const families = new Map<string, VersionInfo[]>();
	for (const b of benches) {
		const root = find(b.name);
		families.set(root, [...(families.get(root) ?? []), b]);
	}

	// Steps to the newest version along the links: 0 for a latest version.
	const hops = new Map<string, number>();
	const hopsOf = (name: string, seen: Set<string>): number => {
		const known = hops.get(name);
		if (known !== undefined) return known;
		if (seen.has(name)) return Infinity; // a cycle in the links
		seen.add(name);
		const next = newer(byName.get(name)!).map((n) => hopsOf(n, seen));
		const h = next.length ? 1 + Math.min(...next) : 0;
		const result = Number.isFinite(h) ? h : 0;
		hops.set(name, result);
		return result;
	};

	const index: VersionIndex = {};
	for (const members of families.values()) {
		if (members.length < 2) continue;
		const ordered = [...members].sort(
			(a, b) =>
				hopsOf(a.name, new Set()) - hopsOf(b.name, new Set()) ||
				compareVersionsDesc(a.name, b.name) ||
				a.name.localeCompare(b.name)
		);
		const familyName = ordered[0].displayName;
		const versions = ordered.map((b) => ({
			name: b.name,
			// `BRIGHT` has no version: its own name when that differs from the
			// family's ("BRIGHT (long)"), else "original".
			label: benchmarkVersion(b.name) ?? (b.displayName !== familyName ? b.displayName : 'original')
		}));
		for (const b of members) index[b.name] = versions;
	}
	return index;
}

/** Whether `name` is the newest of its family (or has no family). */
export function isLatestVersion(name: string, index: VersionIndex): boolean {
	const family = index[name];
	return !family || family[0].name === name;
}

/** Past this many versions, a list folds to the newest `FOLDED_SHOWN`. */
export const FOLD_AT = 5;
export const FOLDED_SHOWN = 4;

/**
 * The versions a folded list shows: every one up to `FOLD_AT`, else the newest
 * `FOLDED_SHOWN` plus `keep` (the open version) wherever it is, in family
 * order. `hidden` counts the rest, for the "+N more" toggle.
 */
export function foldVersions(
	versions: readonly BenchmarkVersion[],
	keep?: string
): { shown: BenchmarkVersion[]; hidden: number } {
	if (versions.length <= FOLD_AT) return { shown: [...versions], hidden: 0 };
	const shown = versions.filter((v, i) => i < FOLDED_SHOWN || v.name === keep);
	return { shown, hidden: versions.length - shown.length };
}
