import type { SummaryRow, TaskMeta } from './types';
import { rowId } from './format';

export const CORPUS_MODES = ['text', 'image', 'image+text'] as const;
export type CorpusMode = (typeof CORPUS_MODES)[number];
export const corpusModeLabel = (mode: string): string =>
	({ text: 'Text', image: 'Image', 'image+text': 'Image + text' })[mode] ?? mode;
export const isVidoreV3 = (name: string): boolean =>
	name === 'ViDoRe(v3)' || name === 'ViDoRe(v3.1)';

export function corpusMode(row: Pick<SummaryRow, 'experiments'>): CorpusMode | null {
	const values = row.experiments?.corpus_modalities;
	if (!Array.isArray(values) || !values.length || values.some((v) => v !== 'text' && v !== 'image'))
		return null;
	const query = row.experiments?.query_modalities;
	if (query != null && (!Array.isArray(query) || query.length !== 1 || query[0] !== 'text'))
		return null;
	return [...new Set(values)].sort().join('+') as CorpusMode;
}

// Match ViDoRe's mean-task/public/private ordering in the API.
function compareScores(a: SummaryRow, b: SummaryRow): number {
	return (
		b.meanTask! - a.meanTask! ||
		(b.meanPublic ?? -Infinity) - (a.meanPublic ?? -Infinity) ||
		(b.meanPrivate ?? -Infinity) - (a.meanPrivate ?? -Infinity) ||
		0
	);
}

/** Select a whole experiment per model after task/language/model filtering. */
export function bestCorpusRows(
	rows: SummaryRow[],
	tasks: TaskMeta[],
	modes: ReadonlySet<string>
): SummaryRow[] {
	if (!tasks.length) return [];
	const best = new Map<string, SummaryRow>();
	const overall = modes.size === CORPUS_MODES.length;
	for (const row of rows) {
		const mode = corpusMode(row);
		// Unspecified historical inputs may compete in Overall. Explicitly
		// incompatible input configurations must not be treated as defaults.
		if (row.experiments?.corpus_modalities != null && !mode) continue;
		const query = row.experiments?.query_modalities;
		if (query != null && (!Array.isArray(query) || query.length !== 1 || query[0] !== 'text'))
			continue;
		if (!overall && (!mode || !modes.has(mode))) continue;
		if (!tasks.every((t) => Number.isFinite(row.scoresByTask[t.name]))) continue;
		const mean = (subset: TaskMeta[]) =>
			subset.length
				? subset.reduce((sum, t) => sum + row.scoresByTask[t.name], 0) / subset.length
				: null;
		const candidate = {
			...row,
			meanTask: mean(tasks),
			meanPublic: mean(tasks.filter((t) => t.isPublic !== false)),
			meanPrivate: mean(tasks.filter((t) => t.isPublic === false))
		};
		const previous = best.get(row.model.name);
		if (
			!previous ||
			compareScores(candidate, previous) < 0 ||
			(compareScores(candidate, previous) === 0 && rowId(candidate) < rowId(previous))
		) {
			best.set(row.model.name, candidate);
		}
	}
	let rank = 0;
	return [...best.values()]
		.sort((a, b) => compareScores(a, b) || a.model.name.localeCompare(b.model.name))
		.map((row, i, sorted) => {
			if (i === 0 || sorted[i - 1].meanTask !== row.meanTask) rank = i + 1;
			return { ...row, rank };
		});
}
