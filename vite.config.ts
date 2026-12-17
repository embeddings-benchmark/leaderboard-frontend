import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [sveltekit()],
	// `process.env.BUILD_NO_PRERENDER` is read by `+layout.ts` / `+page.ts`
	// modules that get bundled into BOTH server and client. Vite doesn't
	// auto-substitute custom `process.env.*` references, so the client
	// bundle would hit `process is not defined` at module load. Inline the
	// build-time value as a literal so the client gets a plain string.
	define: {
		'process.env.BUILD_NO_PRERENDER': JSON.stringify(process.env.BUILD_NO_PRERENDER || '')
	},
	ssr: {
		// lucide-svelte ships raw `.svelte` files behind its subpath exports
		// (the `./icons/<name>.js` shim re-imports `../Icon.svelte`). Without
		// noExternal, Vite leaves the package external during SSR / prerender
		// and Node hits the `.svelte` files directly → ERR_UNKNOWN_FILE_EXTENSION.
		noExternal: ['lucide-svelte']
	}
});
