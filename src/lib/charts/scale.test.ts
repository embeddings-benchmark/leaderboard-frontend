import { describe, expect, it } from 'vitest';
import { fmtCount, linearScale, logScale, niceStep, stepPath, timeScale } from './scale';

describe('niceStep', () => {
	it('picks the nearest 1/2/5 × 10^k', () => {
		expect(niceStep(1.3)).toBe(1);
		expect(niceStep(2.5)).toBe(2);
		expect(niceStep(4)).toBe(5);
		expect(niceStep(8)).toBe(10);
		expect(niceStep(212)).toBe(200);
	});
});

describe('linearScale', () => {
	it('widens the domain to whole steps and maps it onto the range', () => {
		const s = linearScale(612, 1676, [500, 0], (v) => String(v));
		expect(s.ticks.map((t) => t.value)).toEqual([600, 800, 1000, 1200, 1400, 1600, 1800]);
		expect(s(600)).toBe(500);
		expect(s(1800)).toBe(0);
	});

	it('handles a single value', () => {
		const s = linearScale(50, 50, [100, 0], String);
		expect(s.ticks.length).toBeGreaterThan(1);
		expect(s(50)).toBeGreaterThan(0);
		expect(s(50)).toBeLessThan(100);
	});
});

describe('logScale', () => {
	it('puts ticks on powers of ten with compact labels', () => {
		const s = logScale(1e6, 5.8e10, [0, 1000]);
		expect(s.ticks.map((t) => t.label)).toEqual(['1M', '10M', '100M', '1B', '10B']);
		expect(s(1e6)).toBeGreaterThan(0);
		expect(s(5.8e10)).toBeLessThan(1000);
	});

	it('adds 2× / 5× ticks over a narrow span', () => {
		const s = logScale(1e8, 1e9, [0, 1000]);
		expect(s.ticks.map((t) => t.label)).toContain('500M');
	});
});

describe('fmtCount', () => {
	it('abbreviates', () => {
		expect(fmtCount(1)).toBe('1');
		expect(fmtCount(1e3)).toBe('1K');
		expect(fmtCount(2e7)).toBe('20M');
		expect(fmtCount(1.5e9)).toBe('1.5B');
	});
});

describe('timeScale', () => {
	it('ticks on years over a long span', () => {
		const s = timeScale(Date.UTC(2019, 10, 1), Date.UTC(2026, 6, 1), [0, 800]);
		expect(s.ticks.map((t) => t.label)).toEqual([
			'2020',
			'2021',
			'2022',
			'2023',
			'2024',
			'2025',
			'2026'
		]);
	});

	it('ticks on months over a short span', () => {
		const s = timeScale(Date.UTC(2025, 0, 10), Date.UTC(2025, 5, 20), [0, 800]);
		expect(s.ticks[0].label).toMatch(/^(Jan|Feb) 2025$/);
		expect(s.ticks.length).toBeGreaterThan(3);
	});
});

describe('stepPath', () => {
	it('draws horizontal-then-vertical steps', () => {
		expect(
			stepPath([
				[0, 10],
				[5, 8],
				[9, 3]
			])
		).toBe('M0,10H5V8H9V3');
		expect(stepPath([])).toBe('');
	});
});
