import { describe, expect, it } from 'vitest';
import { fmtMetric } from './metric';

// Every main metric the task catalog used when this list was last reviewed,
// with the label we want for it. The live-catalog test below fails when the
// API starts sending a metric that isn't here: check `fmtMetric`'s label for
// it (the UI already shows that fallback) and add it to this table.
const REVIEWED: Record<string, string> = {
	ndcg_at_1: 'nDCG@1',
	ndcg_at_5: 'nDCG@5',
	ndcg_at_10: 'nDCG@10',
	ndcg_at_20: 'nDCG@20',
	ndcg_at_100: 'nDCG@100',
	map_at_5: 'MAP@5',
	map_at_10: 'MAP@10',
	map_at_100: 'MAP@100',
	map_at_1000: 'MAP@1000',
	mrr_at_5: 'MRR@5',
	mrr_at_10: 'MRR@10',
	mrr_at_2247: 'MRR@2247',
	recall_at_1: 'Recall@1',
	recall_at_2: 'Recall@2',
	recall_at_5: 'Recall@5',
	recall_at_10: 'Recall@10',
	recall_at_100: 'Recall@100',
	precision_at_1: 'Precision@1',
	hit_rate_at_1: 'Hit rate@1',
	hit_rate_at_3: 'Hit rate@3',
	hit_rate_at_5: 'Hit rate@5',
	hit_rate_at_10: 'Hit rate@10',
	robustness_at_10: 'Robustness@10',
	max_over_subqueries_map_at_1000: 'Max over subqueries MAP@1000',
	ravenea_ndcg_at_5: 'RAVENEA nDCG@5',
	inspire_recall_at_10: 'INSPIRE recall@10',
	evve_avg_map: 'EVVE avg. MAP',
	'p-MRR': 'p-MRR',
	accuracy: 'Accuracy',
	max_accuracy: 'Max accuracy',
	paired_accuracy: 'Paired accuracy',
	text_acc: 'Text accuracy',
	image_acc: 'Image accuracy',
	taxon_top_1_accuracy: 'Taxon top-1 accuracy',
	f1: 'F1',
	max_ap: 'Max AP',
	lrap: 'LRAP',
	alpha_auc: 'α-AUC',
	v_measure: 'V-measure',
	nmi: 'NMI',
	ami: 'AMI',
	cosine_spearman: 'Cosine Spearman',
	spearman: 'Spearman',
	kendalltau: "Kendall's τ"
};

describe('fmtMetric', () => {
	it.each(Object.entries(REVIEWED))('%s → %s', (key, label) => {
		expect(fmtMetric(key)).toBe(label);
	});

	it('handles metrics it has never seen without leaking underscores', () => {
		expect(fmtMetric('mean_reciprocal_rank_at_7')).toBe('Mean reciprocal rank@7');
		expect(fmtMetric('cosine_pearson')).toBe('Cosine Pearson');
		expect(fmtMetric('some__odd_key_')).toBe('Some odd key');
		expect(fmtMetric('')).toBe('');
		expect(fmtMetric(null)).toBe('');
	});
});

// Live check against the task catalog. CI's unit-test job sets PUBLIC_API_URL;
// skipped when it's unset (e.g. offline local runs).
const API = process.env.PUBLIC_API_URL?.replace(/\/$/, '');

describe.skipIf(!API)('main metrics in the live task catalog', () => {
	it('are all in the reviewed table (add new ones to REVIEWED)', async () => {
		const res = await fetch(`${API}/v1/tasks`);
		expect(res.ok).toBe(true);
		const body = (await res.json()) as unknown;
		const tasks = (Array.isArray(body) ? body : (body as { tasks: unknown[] }).tasks) as {
			mainScore?: string | null;
		}[];
		const seen = new Set(tasks.map((t) => t.mainScore).filter((m): m is string => !!m));
		expect(seen.size).toBeGreaterThan(0);
		const unreviewed = [...seen]
			.filter((m) => !(m in REVIEWED))
			.sort()
			.map((m) => `${m} → ${fmtMetric(m)}`);
		expect(unreviewed, 'new main metrics; review their label and add them to REVIEWED').toEqual([]);
	}, 120_000);
});
