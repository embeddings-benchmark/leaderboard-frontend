<script lang="ts">
	// Emits the `<title>` + Open Graph + Twitter Card meta block for a route.
	// Picked up by Slack / Discord / Twitter (X) / iMessage / LinkedIn / etc.
	// when someone pastes the URL, and by search engines for the SERP snippet.
	//
	// Detail pages (per-benchmark, per-task, per-model) call this with their
	// loaded entity once it's in scope so the card title + description reflect
	// the actual page. The root layout sets sane defaults so /, /benchmarks,
	// /compare, etc. still get *some* preview when shared.

	import { page } from '$app/state';
	import { building } from '$app/environment';
	import { base, resolve } from '$app/paths';
	// MUST be `$env/static/public` — `$env/dynamic/public` reads from
	// `globalThis.__sveltekit_<id>.env`, which SvelteKit only populates
	// when its server runtime is in the request path. adapter-static
	// behind nginx serves prerendered HTML directly, so the dynamic
	// object stays undefined and every import here throws → blank
	// "Loading…" on every page. CI's typecheck reads PUBLIC_API_URL from
	// the workflow env so `svelte-kit sync` emits the type.
	import { PUBLIC_API_URL } from '$env/static/public';
	import { modelPath, shareSafeUrl, slug } from '$lib/format';
	import { CANONICAL_ORIGIN } from '$lib/site';

	interface Props {
		// Card title. Will be suffixed with " · MTEB Leaderboard" so the brand
		// is always visible. Pass the entity name (benchmark / task / model)
		// for detail pages, the section name for catalogs.
		title: string;
		// 1-2 sentence summary. Truncated to 200 chars at render time — most
		// preview cards cap at 180-200 anyway. Markdown stripping is the
		// caller's responsibility (description fields can contain inline
		// emphasis we don't want in the OG text).
		description: string;
		// Absolute or root-relative image URL. The catalog / index pages
		// usually pass undefined and the default dots-icon kicks in.
		image?: string;
		// Per-entity hero variant. When set, ShareMeta points the OG image
		// at the backend's pre-rendered card:
		// `${PUBLIC_API_URL}/og/{kind}/{encodeURIComponent(name)}.png`.
		// The backend's `generate.mjs` renders one per entity, so any
		// benchmark / task / model gets a custom hero — no top-N cut.
		// Falls back to `image` then `og-default.png` when no API URL is
		// configured (offline mock builds).
		entity?: { kind: 'benchmark' | 'task' | 'model'; name: string };
		// Twitter card style. `summary_large_image` displays a wide hero card
		// (recommended for the benchmark / task / model detail pages so the
		// MTEB brand reads at a glance). `summary` is a smaller square card.
		twitterCard?: 'summary' | 'summary_large_image';
	}
	let { title, description, image, entity, twitterCard = 'summary_large_image' }: Props = $props();

	// The home page leads with the brand, so it gets no suffix.
	let fullTitle = $derived(
		title.startsWith('MTEB Leaderboard') ? title : `${title} · MTEB Leaderboard`
	);
	// Cap to 200 chars — every major social card truncates around there, and
	// the per-call slice keeps the meta tag short. Strips newlines too because
	// some readers (Slack) treat newlines as <br> inside the card body.
	let desc = $derived(description.replace(/\s+/g, ' ').trim().slice(0, 200));
	// Absolute origin needed for OG / Twitter — relative URLs don't resolve in
	// the crawler. `page.url` is available during SSR / prerender and after
	// client hydration; on the SSR pass with no host (vite dev), origin is
	// `http://localhost:5173`, which is fine for local sharing tests.
	let origin = $derived(page.url.origin);
	// Entity pages point at their slug URL, so old raw-name copies
	// (`/benchmark/MTEB(eng, v2)`) and API aliases share one canonical URL.
	let entityPath = $derived.by(() => {
		if (!entity) return null;
		switch (entity.kind) {
			case 'benchmark':
				return resolve('/benchmark/[name]', { name: slug(entity.name) });
			case 'task':
				return resolve('/tasks/[name]', { name: slug(entity.name) });
			case 'model':
				return resolve('/models/[...name=modelName]', { name: modelPath(entity.name) });
		}
	});
	// `url.search` throws while prerendering (it's always empty then anyway).
	// Elsewhere, encode leftover raw parens: LinkedIn cuts a trailing `)`.
	let shareUrl = $derived(
		entityPath
			? `${origin}${entityPath}${building ? '' : shareSafeUrl(page.url.search)}`
			: shareSafeUrl(page.url.href)
	);
	// For search engines: one URL per page, without the query (tabs, filters,
	// pins) and on the same host for the Hugging Face copy of the site.
	let canonicalUrl = $derived(
		`${CANONICAL_ORIGIN}${entityPath ?? (page.url.pathname.replace(/\/+$/, '') || '/')}`
	);
	// Per-entity hero takes precedence when the caller declares one. The
	// PNG is served by the mteb FastAPI backend out of its persistent
	// /data/og volume (see `mteb/api/og/generate.mjs`). When PUBLIC_API_URL
	// isn't set (offline mock build), `entityImage` resolves to null and
	// the fallback chain below kicks in.
	let apiBase = $derived(PUBLIC_API_URL?.trim().replace(/\/$/, '') || '');
	// Encode each path segment individually so model names like
	// `microsoft/harrier-oss-v1-27b` stay nested in the URL — Starlette's
	// StaticFiles decodes `%2F` to `/` before file lookup, so a single
	// encoded slug always 404s. Per-segment encoding mirrors the
	// frontend route layout (`/models/[...name]`).
	let entityImage = $derived(
		entity && apiBase
			? `${apiBase}/og/${entity.kind}/${entity.name
					.split('/')
					.map(encodeURIComponent)
					.join('/')}.png`
			: null
	);
	// Pages without an entity hero (home, /compare, the catalog index
	// pages) fall back to the shipped `static/og-default.png` so social
	// previewers still render a card. The PNG has to exist at build time
	// for SvelteKit's prerender link-check to pass — committed under
	// `static/`, served as `${base}/og-default.png`.
	let absImage = $derived<string>(
		entityImage ??
			(image
				? image.startsWith('http')
					? image
					: `${origin}${image.startsWith('/') ? image : `/${image}`}`
				: `${origin}${base}/og-default.png`)
	);
</script>

<svelte:head>
	<title>{fullTitle}</title>
	<meta name="description" content={desc} />
	<link rel="canonical" href={canonicalUrl} />
	<!-- Viewport is normally set once in app.html, but emitting it here too
	     guarantees every prerendered page declares it without us needing to
	     remember on a per-route basis. Duplicates collapse to the last value
	     in browsers — the value is the same, so it's a no-op. -->
	<meta name="viewport" content="width=device-width, initial-scale=1" />

	<!-- Open Graph: drives the rich preview on Slack, Discord, Facebook,
	     LinkedIn, iMessage, and most chat clients. `og:type=website` is the
	     generic catch-all; we don't need `article` since these are catalog
	     pages, not blog posts. -->
	<meta property="og:type" content="website" />
	<meta property="og:site_name" content="MTEB Leaderboard" />
	<meta property="og:title" content={fullTitle} />
	<meta property="og:description" content={desc} />
	<meta property="og:url" content={shareUrl} />
	<!-- Image dimensions + MIME help crawlers (LinkedIn especially) lay
	     the card out without having to download + inspect the PNG. Every
	     hero we ship is the standard 1200 × 630 OG box. -->
	<meta property="og:image" content={absImage} />
	<meta property="og:image:type" content="image/png" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />

	<!-- Twitter Card: Twitter (X) reads its own namespace alongside OG. We
	     mirror the same image + text; `summary_large_image` shows a wide
	     hero, `summary` shows a square thumb next to text. -->
	<meta name="twitter:card" content={twitterCard} />
	<meta name="twitter:title" content={fullTitle} />
	<meta name="twitter:description" content={desc} />
	<meta name="twitter:image" content={absImage} />
	<meta name="twitter:image:type" content="image/png" />
	<meta name="twitter:image:width" content="1200" />
	<meta name="twitter:image:height" content="630" />
</svelte:head>
