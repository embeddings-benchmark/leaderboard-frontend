import { describe, expect, it } from 'vitest';
import { bestCorpusRows, corpusMode, CORPUS_MODES } from './corpus-modalities';
import type { SummaryRow, TaskMeta } from './types';

const tasks = [
	{ name: 'A', isPublic: true },
	{ name: 'B', isPublic: false }
] as TaskMeta[];
const modes = new Set(CORPUS_MODES);
const run = (name: string, id: string, mode: string[] | null, scores: Record<string, number>) =>
	({
		model: { name, modalities: ['image', 'text'] },
		experimentId: id,
		experiments: mode ? { corpus_modalities: mode } : null,
		scoresByTask: scores
	}) as SummaryRow;

describe('corpus run selection', () => {
	it('retains an unclassified default in Overall without inferring from capabilities', () => {
		const base = run('A', '', null, { A: 0.9, B: 0.9 });
		const text = run('A', 'text', ['text'], { A: 0.7, B: 0.8 });
		expect(corpusMode(base)).toBeNull();
		expect(bestCorpusRows([text, base], tasks, modes)[0].experimentId).toBe('');
		expect(bestCorpusRows([text, base], tasks, new Set(['text']))[0].experimentId).toBe('text');
		expect(bestCorpusRows([text, base], tasks, new Set(['image']))).toEqual([]);
	});
	it('keeps whole revisions and reselects after task filtering', () => {
		const first = run('A', 'rev1', ['text'], { A: 0.9, B: 0.3 });
		const second = run('A', 'rev2', ['text'], { A: 0.6, B: 0.8 });
		const partial = run('A', 'rev3', ['text'], { A: 1 });
		expect(bestCorpusRows([first, second, partial], tasks, modes)[0]).toMatchObject({
			experimentId: 'rev2',
			meanTask: 0.7,
			meanPublic: 0.6,
			meanPrivate: 0.8
		});
		expect(bestCorpusRows([first, second], tasks.slice(0, 1), modes)[0].experimentId).toBe('rev1');
		expect(bestCorpusRows([partial], tasks, modes)).toEqual([]);
	});
	it('resolves equal runs deterministically and gives tied models the same rank', () => {
		const a = run('A', 'a', ['text'], { A: 0.8, B: 0.8 });
		const z = run('A', 'z', ['image'], { A: 0.8, B: 0.8 });
		const b = run('B', 'b', ['image'], { A: 0.8, B: 0.8 });
		const c = run('C', 'c', ['image'], { A: 0.7, B: 0.7 });
		const selected = bestCorpusRows([z, c, b, a], tasks, modes);
		expect(selected.map((row) => row.experimentId)).toEqual(['a', 'b', 'c']);
		expect(selected.map((row) => row.rank)).toEqual([1, 1, 3]);
		expect(bestCorpusRows([a], [], modes)).toEqual([]);
	});
	it('uses public and private means to break equal task means, as the API does', () => {
		const higherPublic = run('Z', 'z', ['text'], { A: 0.9, B: 0.3 });
		const lowerPublic = run('Z', 'a', ['image'], { A: 0.6, B: 0.6 });
		expect(bestCorpusRows([lowerPublic, higherPublic], tasks, modes)[0].experimentId).toBe('z');
		const otherModel = { ...lowerPublic, model: { ...lowerPublic.model, name: 'A' } };
		const rows = bestCorpusRows([otherModel, higherPublic], tasks, modes);
		expect(rows.map((r) => r.model.name)).toEqual(['Z', 'A']);
		expect(rows.map((r) => r.rank)).toEqual([1, 1]);
	});
	it('recognizes exact corpus combinations and text query configurations only', () => {
		expect(corpusMode({ experiments: { corpus_modalities: ['text', 'image'] } })).toBe(
			'image+text'
		);
		expect(
			corpusMode({ experiments: { corpus_modalities: ['image'], query_modalities: ['image'] } })
		).toBeNull();
		expect(corpusMode({ experiments: { corpus_modalities: ['text', 'audio'] } })).toBeNull();
		expect(corpusMode({ experiments: { corpus_modalities: [] } })).toBeNull();
		const incompatible = run('A', 'other', ['image'], { A: 1, B: 1 });
		incompatible.experiments!.query_modalities = ['image'];
		expect(bestCorpusRows([incompatible], tasks, modes)).toEqual([]);
	});
});
