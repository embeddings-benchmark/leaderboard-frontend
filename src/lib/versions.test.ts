import { describe, expect, it } from 'vitest';
import { foldVersions, isLatestVersion, versionIndex } from './versions';

const b = (
	name: string,
	version: string | null,
	newVersion?: string[],
	displayName = 'Multilingual'
) => ({
	name,
	version,
	displayName,
	newVersion
});

describe('versionIndex', () => {
	it('groups a chain of versions, newest first', () => {
		const index = versionIndex([
			b('MTEB(Multilingual, v2)', 'v2', ['MTEB(Multilingual, v2.1)']),
			b('MTEB(Multilingual, v1)', 'v1', ['MTEB(Multilingual, v2)']),
			b('MTEB(Multilingual, v2.2)', 'v2.2'),
			b('MTEB(Multilingual, v2.1)', 'v2.1', ['MTEB(Multilingual, v2.2)']),
			b('MTEB(eng, v2)', 'v2', undefined, 'English')
		]);
		const labels = index['MTEB(Multilingual, v1)'].map((v) => v.label);
		expect(labels).toEqual(['v2.2', 'v2.1', 'v2', 'v1']);
		// Every member points at the same family; a benchmark alone has none.
		expect(index['MTEB(Multilingual, v2.2)']).toBe(index['MTEB(Multilingual, v1)']);
		expect(index['MTEB(eng, v2)']).toBeUndefined();
		expect(isLatestVersion('MTEB(Multilingual, v2.2)', index)).toBe(true);
		expect(isLatestVersion('MTEB(Multilingual, v2.1)', index)).toBe(false);
		expect(isLatestVersion('MTEB(eng, v2)', index)).toBe(true);
	});

	it('labels versions without a version tag by name, or "original"', () => {
		const index = versionIndex([
			b('BRIGHT', null, ['BRIGHT(v1.1)'], 'Reasoning Retrieval'),
			b('BRIGHT (long)', null, ['BRIGHT(v1.1)'], 'BRIGHT (long)'),
			b('BRIGHT(v1.1)', 'v1.1', undefined, 'Reasoning Retrieval')
		]);
		expect(index['BRIGHT'].map((v) => v.label)).toEqual(['v1.1', 'original', 'BRIGHT (long)']);
	});

	it('ignores links to benchmarks outside the catalog', () => {
		const index = versionIndex([
			b('MTEB(Multilingual, v2.1)', 'v2.1', ['MTEB(Multilingual, v2.2)'])
		]);
		expect(index).toEqual({});
	});

	it('orders sibling versions by metadata even when names lack versions', () => {
		const index = versionIndex([
			b('Z', 'v1.10', ['Current']),
			b('A', 'v1.2', ['Current']),
			b('Current', 'v2')
		]);
		expect(index.Current.map((v) => v.label)).toEqual(['v2', 'v1.10', 'v1.2']);
	});
	it('survives a cycle in the links', () => {
		const index = versionIndex([b('X(v1)', 'v1', ['X(v2)']), b('X(v2)', 'v2', ['X(v1)'])]);
		// No order makes sense here; it just mustn't hang or drop a version.
		expect(index['X(v1)'].map((v) => v.label).sort()).toEqual(['v1', 'v2']);
	});
});

describe('foldVersions', () => {
	const family = ['v3.4', 'v3.3', 'v3.2', 'v3.1', 'v3', 'v2', 'v1'].map((label) => ({
		name: `X(${label})`,
		label
	}));
	const labels = (vs: { label: string }[]) => vs.map((v) => v.label);

	it('keeps short lists whole', () => {
		expect(foldVersions(family.slice(0, 5))).toEqual({ shown: family.slice(0, 5), hidden: 0 });
	});

	it('shows the newest four of a long list', () => {
		const { shown, hidden } = foldVersions(family);
		expect(labels(shown)).toEqual(['v3.4', 'v3.3', 'v3.2', 'v3.1']);
		expect(hidden).toBe(3);
	});

	it('keeps the open version, in family order', () => {
		const { shown, hidden } = foldVersions(family, 'X(v2)');
		expect(labels(shown)).toEqual(['v3.4', 'v3.3', 'v3.2', 'v3.1', 'v2']);
		expect(hidden).toBe(2);
	});
});
