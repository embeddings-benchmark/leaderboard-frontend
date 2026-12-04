import { describe, expect, it } from 'vitest';
import { flattenMenu, replaceMenuLeaves, type Benchmark, type MenuEntry } from './types';

const bench = (name: string): Benchmark => ({ name, displayName: name }) as Benchmark;

describe('replaceMenuLeaves', () => {
	const menu: MenuEntry[] = [
		{
			name: 'Language',
			children: [bench('Europe v1'), { name: 'Nested', children: [bench('Indic v1')] }]
		}
	];
	const names = (m: MenuEntry[]) => flattenMenu(m).map((b) => b.name);

	it('swaps a leaf for its replacement, nested ones included', () => {
		const out = replaceMenuLeaves(
			menu,
			new Map([
				['Europe v1', bench('Europe v1.1')],
				['Indic v1', bench('Indic v2')]
			])
		);
		expect(names(out)).toEqual(['Europe v1.1', 'Indic v2']);
		// The input menu is left untouched.
		expect(names(menu)).toEqual(['Europe v1', 'Indic v1']);
	});

	it('skips a swap whose replacement is already in the menu', () => {
		const both: MenuEntry[] = [
			{ name: 'Language', children: [bench('Europe v1'), bench('Europe v1.1')] }
		];
		const out = replaceMenuLeaves(both, new Map([['Europe v1', bench('Europe v1.1')]]));
		expect(names(out)).toEqual(['Europe v1', 'Europe v1.1']);
	});

	it('leaves names without a replacement alone', () => {
		expect(names(replaceMenuLeaves(menu, new Map()))).toEqual(['Europe v1', 'Indic v1']);
	});
});
