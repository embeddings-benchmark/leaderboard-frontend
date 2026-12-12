import { untrack } from 'svelte';

import { readParams, updateUrl } from '$lib/url-state';
import { DEFAULT_SCORE, isScoreKey, type ScoreKey } from '$lib/score';

export type SizeAxis = 'active' | 'total';

// The score the benchmark page ranks by (`?score=`, picked in the Summary
// table's score header and the charts' Y axis) and the Perf × Size chart's
// x axis (`?x=total`). Defaults stay out of the URL so the canonical share
// link for the default view stays clean. A score the current benchmark lacks
// is resolved per page with `effectiveScore`, not rewritten here, so switching
// back to a benchmark that has it restores the pick.
function createScoreState() {
	const params = readParams();
	const s = params.get('score');
	let key = $state<ScoreKey>(isScoreKey(s) ? s : DEFAULT_SCORE);
	let sizeAxis = $state<SizeAxis>(params.get('x') === 'total' ? 'total' : 'active');
	// The charts' 95% interval whiskers (Elo only), `?ci=1`.
	let showCi = $state(params.get('ci') === '1');

	return {
		get key() {
			return key;
		},
		set key(v: ScoreKey) {
			key = v;
			untrack(() => updateUrl({ score: v === DEFAULT_SCORE ? null : v }));
		},
		get sizeAxis() {
			return sizeAxis;
		},
		set sizeAxis(v: SizeAxis) {
			sizeAxis = v;
			untrack(() => updateUrl({ x: v === 'active' ? null : v }));
		},
		get showCi() {
			return showCi;
		},
		set showCi(v: boolean) {
			showCi = v;
			untrack(() => updateUrl({ ci: v ? '1' : null }));
		}
	};
}

export const score = createScoreState();
