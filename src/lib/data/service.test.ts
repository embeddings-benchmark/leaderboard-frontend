import { describe, expect, it, vi } from 'vitest';
vi.mock('$env/static/public', () => ({ PUBLIC_API_URL: 'http://test-api' }));
import { loadPerLanguage } from './service';

describe('per-language task scope', () => {
	it('normalizes selected tasks in the request and caches each scope separately', async () => {
		const fetcher = vi.fn<typeof fetch>(
			async () => new Response(JSON.stringify({ benchmarkName: 'ViDoRe(v3.1)', rows: [] }))
		);
		await loadPerLanguage('ViDoRe(v3.1)', fetcher, ['B', 'A', 'A']);
		await loadPerLanguage('ViDoRe(v3.1)', fetcher, ['A', 'B']);
		expect(fetcher).toHaveBeenCalledTimes(1);
		const url = new URL(fetcher.mock.calls[0][0] as string);
		expect(url.searchParams.getAll('tasks')).toEqual(['A', 'B']);
		await loadPerLanguage('ViDoRe(v3.1)', fetcher, ['A']);
		await loadPerLanguage('ViDoRe(v3.1)', fetcher);
		expect(fetcher).toHaveBeenCalledTimes(3);
		expect(new URL(fetcher.mock.calls[2][0] as string).search).toBe('');
	});
});
