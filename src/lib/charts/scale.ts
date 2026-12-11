// Scales and ticks for the hand-drawn SVG charts (`ScatterChart.svelte`).
// Kept dependency-free and pure so they're unit-testable without a DOM.

export interface Tick {
	value: number;
	label: string;
}

export interface Scale {
	/** Data value → pixel. */
	(v: number): number;
	domain: [number, number];
	ticks: Tick[];
}

/** 1, 2 or 5 × 10^k nearest to `raw` (on a log scale, as d3 does). */
export function niceStep(raw: number): number {
	if (!(raw > 0) || !Number.isFinite(raw)) return 1;
	const pow = 10 ** Math.floor(Math.log10(raw));
	const f = raw / pow;
	return (f >= Math.SQRT2 * 5 ? 10 : f >= Math.sqrt(10) ? 5 : f >= Math.SQRT2 ? 2 : 1) * pow;
}

/**
 * Linear scale over `[min, max]`, widened to whole tick steps so the first
 * and last gridline sit on the plot edges. `count` is the rough number of
 * intervals wanted.
 */
export function linearScale(
	min: number,
	max: number,
	range: [number, number],
	format: (v: number) => string,
	count = 5
): Scale {
	if (min === max) {
		const pad = Math.abs(min) * 0.05 || 1;
		min -= pad;
		max += pad;
	}
	const step = niceStep((max - min) / count);
	const lo = Math.floor(min / step) * step;
	const hi = Math.ceil(max / step) * step;
	const ticks: Tick[] = [];
	// Index-based so float drift can't add or drop the last tick.
	const n = Math.round((hi - lo) / step);
	for (let i = 0; i <= n; i++) {
		const v = lo + i * step;
		ticks.push({ value: v, label: format(v) });
	}
	return makeScale([lo, hi], range, (v) => v, ticks);
}

/** Compact count: 1, 10, 100, 1K, …, 1M, 10M, 1B, 100B. */
export function fmtCount(v: number): string {
	const units: [number, string][] = [
		[1e12, 'T'],
		[1e9, 'B'],
		[1e6, 'M'],
		[1e3, 'K']
	];
	for (const [n, u] of units) {
		if (v >= n) return `${trim(v / n)}${u}`;
	}
	return trim(v);
}
function trim(v: number): string {
	return Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, '');
}

/**
 * Log10 scale over `[min, max]` (both > 0), padded a little on each side so
 * edge points aren't cut in half. Ticks on powers of ten; when the data spans
 * under ~2 decades, 2× and 5× ticks are added so there are enough gridlines.
 */
export function logScale(min: number, max: number, range: [number, number]): Scale {
	const lmin = Math.log10(Math.max(min, Number.MIN_VALUE));
	const lmax = Math.log10(Math.max(max, Number.MIN_VALUE));
	const pad = Math.max((lmax - lmin) * 0.04, 0.15);
	const lo = lmin - pad;
	const hi = lmax + pad;
	const mults = hi - lo < 2 ? [1, 2, 5] : [1];
	const ticks: Tick[] = [];
	for (let e = Math.floor(lo); e <= Math.ceil(hi); e++) {
		for (const m of mults) {
			const v = m * 10 ** e;
			const lv = Math.log10(v);
			if (lv >= lo && lv <= hi) ticks.push({ value: v, label: fmtCount(v) });
		}
	}
	return makeScale([lo, hi], range, (v) => Math.log10(Math.max(v, Number.MIN_VALUE)), ticks, [
		10 ** lo,
		10 ** hi
	]);
}

const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Time scale over epoch-ms `[min, max]` (UTC), padded 3% each side. Yearly
 * ticks when the span covers ≥ 2 years, else every 1/2/3/6 months.
 */
export function timeScale(min: number, max: number, range: [number, number]): Scale {
	if (min === max) {
		min -= 30 * DAY;
		max += 30 * DAY;
	}
	const pad = (max - min) * 0.03;
	const lo = min - pad;
	const hi = max + pad;
	const start = new Date(lo);
	const ticks: Tick[] = [];
	const years = (hi - lo) / (365.25 * DAY);
	if (years >= 2) {
		const yStep = Math.max(1, Math.ceil(years / 8));
		for (let y = start.getUTCFullYear(); ; y += yStep) {
			const t = Date.UTC(y, 0, 1);
			if (t > hi) break;
			if (t >= lo) ticks.push({ value: t, label: String(y) });
		}
	} else {
		const months = years * 12;
		const mStep = [1, 2, 3, 6].find((s) => months / s <= 8) ?? 12;
		let y = start.getUTCFullYear();
		let m = start.getUTCMonth();
		for (;;) {
			const t = Date.UTC(y, m, 1);
			if (t > hi) break;
			if (t >= lo && m % mStep === 0) ticks.push({ value: t, label: `${MONTHS[m]} ${y}` });
			m += 1;
			if (m === 12) {
				m = 0;
				y += 1;
			}
		}
	}
	return makeScale([lo, hi], range, (v) => v, ticks);
}

function makeScale(
	[d0, d1]: [number, number],
	[r0, r1]: [number, number],
	transform: (v: number) => number,
	ticks: Tick[],
	domain: [number, number] = [d0, d1]
): Scale {
	const k = (r1 - r0) / (d1 - d0 || 1);
	const scale = ((v: number) => r0 + (transform(v) - d0) * k) as Scale;
	scale.domain = domain;
	scale.ticks = ticks;
	return scale;
}

/**
 * SVG path for a step-after line through `pts` (already in pixels, sorted by
 * x): hold each y until the next point's x, then step to its y.
 */
export function stepPath(pts: readonly [number, number][]): string {
	if (pts.length === 0) return '';
	let d = `M${pts[0][0]},${pts[0][1]}`;
	for (let i = 1; i < pts.length; i++) d += `H${pts[i][0]}V${pts[i][1]}`;
	return d;
}
