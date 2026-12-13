// Display names for task main metrics (`TaskMeta.mainScore`, e.g. `ndcg_at_10`).
//
// The API sends mteb's raw metric keys. `fmtMetric` turns any of them into a
// readable label: known tokens get their usual spelling (nDCG, MAP, MRR, …),
// `_at_k` becomes `@k`, the rest is split on `_` and sentence-cased. A metric
// the table below doesn't know still renders sensibly; `metric.test.ts` checks
// the live task catalog against a reviewed list so a new one gets noticed.

const TOKENS: Record<string, string> = {
	ndcg: 'nDCG',
	map: 'MAP',
	mrr: 'MRR',
	ap: 'AP',
	auc: 'AUC',
	f1: 'F1',
	nmi: 'NMI',
	ami: 'AMI',
	lrap: 'LRAP',
	acc: 'accuracy',
	avg: 'avg.',
	kendalltau: "Kendall's τ",
	spearman: 'Spearman',
	pearson: 'Pearson',
	cosine: 'cosine',
	euclidean: 'Euclidean',
	manhattan: 'Manhattan',
	evve: 'EVVE',
	ravenea: 'RAVENEA',
	inspire: 'INSPIRE'
};

// Whole-key overrides where token-by-token reads wrong.
const WHOLE: Record<string, string> = {
	v_measure: 'V-measure',
	alpha_auc: 'α-AUC'
};

/** Readable label for an mteb metric key; '' stays ''. */
export function fmtMetric(key: string | null | undefined): string {
	if (!key) return '';
	if (WHOLE[key]) return WHOLE[key];
	// `top_1` → `top-1`, `_at_10` → `@10`, keep already-spelled keys like `p-MRR`.
	const s = key.replace(/_at_(\d+)/g, '@$1').replace(/(^|_)top_(\d+)/g, '$1top-$2');
	const words = s
		.split(/_+/)
		.filter(Boolean)
		.map((w) => {
			const [head, at] = w.split('@');
			const t = TOKENS[head.toLowerCase()] ?? head;
			return at != null ? `${t}@${at}` : t;
		});
	if (!words.length) return key;
	const [first, ...rest] = words;
	// Sentence case: capitalise the first word unless it is a styled token
	// (nDCG, p-MRR) that already carries its own case.
	const lead = first === first.toLowerCase() ? first[0].toUpperCase() + first.slice(1) : first;
	return [lead, ...rest].join(' ');
}
