// Names for the plain links in the prerendered HTML. The cards only render
// after hydration, so without these a crawler finds no benchmark pages here.
import type { PageServerLoad } from './$types';
import { loadBenchmarks } from '$lib/data/service';
import { benchmarkLabel } from '$lib/format';
import { isLatestVersion, versionIndex } from '$lib/versions';

export const load: PageServerLoad = async () => {
	if (process.env.BUILD_NO_PRERENDER) return { links: [] };
	const catalog = await loadBenchmarks();
	const versions = versionIndex(catalog);
	return {
		links: catalog
			.filter((b) => isLatestVersion(b.name, versions))
			.map((b) => ({ name: b.name, label: benchmarkLabel(b) }))
	};
};
