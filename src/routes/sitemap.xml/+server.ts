// Prerendered sitemap: the index pages and every detail page under its slug
// URL (not the old raw-name copies). Linked from `static/robots.txt`.
import { resolve } from '$app/paths';
import type { RequestHandler } from './$types';
import { loadBenchmarks, loadModels, loadTasks } from '$lib/data/service';
import { modelPath, slug } from '$lib/format';
import { CANONICAL_ORIGIN } from '$lib/site';

export const prerender = !process.env.BUILD_NO_PRERENDER;

export const GET: RequestHandler = async () => {
	const [benchmarks, models, tasks] = await Promise.all([
		loadBenchmarks(),
		loadModels({}),
		loadTasks({})
	]);
	const paths = [
		resolve('/'),
		resolve('/benchmarks'),
		resolve('/models'),
		resolve('/tasks'),
		resolve('/compare'),
		...benchmarks.map((b) => resolve('/benchmark/[name]', { name: slug(b.name) })),
		...models.map((m) => resolve('/models/[...name=modelName]', { name: modelPath(m.name) })),
		...tasks.map((t) => resolve('/tasks/[name]', { name: slug(t.name) }))
	];
	// Slugs hold only URL-safe characters, so nothing needs XML escaping.
	const urls = [...new Set(paths)].map((p) => `<url><loc>${CANONICAL_ORIGIN}${p}</loc></url>`);
	return new Response(
		`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`,
		{ headers: { 'Content-Type': 'application/xml' } }
	);
};
