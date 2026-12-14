# CLAUDE.md

SvelteKit + TypeScript + Svelte 5 (runes mode) port of the MTEB Gradio leaderboard. Deployed as a static site to a Hugging Face Space (via `Dockerfile` + nginx) and GitHub Pages. Runtime data source is the **mteb FastAPI service** (`embeddings-benchmark/mteb`, branch `api`). `PUBLIC_API_URL` is required — no mock fallback.

## Commands

`Makefile` wraps the npm scripts.

```sh
make dev              # vite dev on http://localhost:5173
make build            # vite build
make deploy-build     # vite build with no base path (matches CI; custom domain serves from root)
make preview          # serve build/ on http://localhost:4173
make check            # svelte-kit sync && svelte-check
make lint             # prettier --check . && eslint .
make format           # prettier --write .
make test             # build + Playwright e2e
make kill-ports       # free 5173/5174/4173/8787 — the ONLY way to stop dev/preview/mock servers
```

**Stopping servers: always use `make kill-ports`.** Never run `lsof -ti :PORT | xargs kill` (or `pkill`/`kill` on a port) yourself — without `-sTCP:LISTEN` it also matches browser tabs connected to the port and kills the user's browser. Prefer starting servers in the background and stopping them with `make kill-ports`.

Single test: `npx playwright test tests/tab-switch.e2e.ts`. Playwright `reuseExistingServer: true` so iterating against a running preview works.

### Env vars

Read via `$env/static/public` (build-time inlined):

- `PUBLIC_API_URL` — **required**, base URL of FastAPI. Loaders throw if unset.
- `PUBLIC_SITE_URL` — canonical origin for `prerender.origin` and OG / canonical URLs.
- `BASE_PATH` — build-time path prefix. Empty for both the Space and GitHub Pages (Pages serves from the `leaderboard.mteb.org` custom domain at root, via `static/CNAME`).
- `BUILD_NO_PRERENDER=1` — skips prerender locally (read by `+layout.ts` + detail `+page.ts`). Inlined via Vite `define` in `vite.config.ts`.

## Routes

`/explorer` prefix is gone — every route is at the site root.

| Route                           | Purpose                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------ |
| `/`                             | Three featured `PrimaryLeaderTile`s + a 2×2 of `SectionTile`s (two random benchmarks each) |
| `/benchmarks`                   | Catalog + sidebar filters (Modality / Task type / Domain)                                  |
| `/benchmark/[name]`             | Hero + tabs (Summary / Perf×Size / Perf×Time / Per task / Per language / Info)             |
| `/models` + `/models/[...name]` | Index + detail. Rest-param accepts `org/name` (validated by `params/modelName.ts`)         |
| `/tasks` + `/tasks/[name]`      | Index + detail, sidebar mirrors `/benchmarks`                                              |
| `/compare`                      | Up to 4 models, read like a model release (see **Compare** below)                          |

**URL slugs:** detail routes use readable slugs (`MTEB(eng, v2)` → `/benchmark/MTEB-eng-v2`) from `slug()` / `modelPath()` in `format.ts`; always build entity links through them. Slugs are lossy, so loaders map them back via the prerendered `/slugs/{kind}.json` index (`loadSlugIndex` + `resolveSlugParam`); the build fails on a slug collision. Old raw-name URLs still prerender (for link previews) and redirect to the slug in the browser, keeping the query string.

**Home tiles:** each `SectionTile` shows two random benchmarks of its menu section (description, model / task counts, modalities, all from the menu payload, so no scores are fetched), with no label; a grey shuffle mark by the cards (not a button) says the pick is random. The random pick lands after mount (fade-in), so hydration matches the prerendered HTML.

**Benchmark names:** several versions share a display name ("English" is `MTEB(eng, v1)` and `MTEB(eng, v2)`), so tiles and the catalog table add a `.bench-version` tag from `benchmarkVersion()`; prose uses `benchmarkLabel()` ("English v2"). Don't show the exact name outside the benchmark hero. Benchmark icons from the API are not rendered.

**Benchmark versions:** `$lib/versions.ts` groups benchmarks into families by following `newVersion` links (`versionIndex`, newest first). `/benchmarks` shows one card per family (its latest version) with a "Versions" row of links, folded past five; searching an older version's name finds the card. The benchmark hero has a version switcher (keeps the query) and, on an older version, a notice linking the latest. The page reads the family from the prerendered `/versions.json` (`loadVersionIndex`), not the catalog, which is too big to inline per page.

Components live under `src/lib/components/` — read them before adding new ones. Shared toolbar widgets (`SearchInput`, `SortDirIcon`, `DownloadButton`, `SortHeader`) and floating actions (`ShareUrlButton` bottom-right, `ScrollToTopButton` bottom-left) appear on every overview / detail page.

## Data flow

```
FastAPI (PUBLIC_API_URL + /v1)
   ↓
src/lib/data/service.ts   ← only place that calls fetch()
                            + cachedHttp (LRU 64 / 10_000 during build) + inflight dedupe
                            + normalization (enrichSummary, normalizeTaskMeta, …)
   ↓
src/lib/stores/*.svelte.ts   ← leaderboard, filters, pinned, sort
```

- `service.ts` is the **only** branch point for HTTP. Format helpers (`apiUrl()` in `format.ts`, OG URL in `ShareMeta`) only build URLs, they don't fetch.
- **Catalog-driven cache priming**: `loadBenchmarks()` / `loadTasks()` / `loadModels()` iterate the full catalog and `cacheTouch()` every per-name slot — eliminates the 1+N round-trip during prerender. Only happens when called without filters.
- `enrichSummary` dedupes `taskTypes` / `tasks` because at least one benchmark (`MTEB(cmn, v1)`) ships duplicates and crashed keyed `{#each}` blocks.

## Stores (runes singletons)

All four under `src/lib/stores/*.svelte.ts` use the same factory-with-closure pattern. **Read these before adding new state.** Notable gotchas:

- `leaderboard.select(name)` uses an `inflight` counter to discard stale async results.
- `filters.initFor(summary)` is **write-only** — never read `state.*` from the effect that calls it, or you'll hit `effect_update_depth_exceeded`.
- `pinnedModels` is a single shared `Set<string>` across every table. Each model-row table sorts pinned rows to top via its own `sortedRows = $derived.by(...)`.
- `sort.svelte.ts` exports `createSortState<K>()` per-table; state syncs to URL via `replaceState()`.

## Svelte 5 conventions

- Runes mode is enforced for project files. Stores use `$state(...)`, never legacy `writable`/`readable`.
- `$derived(expr)` for values, `$derived.by(() => { ... })` for blocks. `$derived(() => fn())` stores the function — bug.
- `let foo = $state(prop)` triggers "captures initial value"; wrap with `untrack(() => prop ?? default)` for one-shot prop snapshots (see `RangeSlider`, `FilterContent`).
- **`$state.raw` for large reassigned objects.** If a field is only ever `field = newValue` (no deep mutation), use `$state.raw`. Heavy payloads (`benchmark`, `summary`, `availableTasks`, the `available*` lists in `filters.svelte.ts`) all do.
- **`$effect` is not a data fetcher.** Don't write `$effect(() => { someAsync().then(v => state = v) })`. Use a `+page.ts` `load` instead.
- `{#each}` keys must be content-derived (`name` / `id` / composite), not array indices.

## SvelteKit load / data flow

Default shape: typed `+page.ts` loader that **streams** data via unresolved promises — direct visits get fully-resolved HTML, client-side nav paints shell + skeleton then fills in. Pages consume the promise in a `$effect` with a stale-guard. Use `cachedHttp` so warm-cache navs resolve synchronously.

- **Two loader shapes**:
  1. Single streamed promise (`/tasks`, `/benchmarks` index): loader returns `{ tasks: derivePromise() }`; page reads via `$effect` + `data.tasks === p` stale-guard.
  2. Eager metadata + client-side scores (`/tasks/[name]`, `/models/[...name]`, `/`): `await` cheap metadata in `load()`; heavy `/scores` fetched in a client-only `$effect` directly. Streaming `/scores` during prerender added ~1000 round-trips and bloated HTML; this keeps the hero prerendered while scores hydrate client-side. Stale-guard via `taskName === name` inside the effect.
- **Streamed promises must never reject during prerender** — wrap potentially-failing fetches in a discriminated union: `Promise<{ ok: true; data: T } | { ok: false; error: string }>` (see `ScoresResult`).
- **Prefetch via `data-sveltekit-preload-data="hover"`** (set globally in `app.html`). Detail loaders must **return** the prefetched value, not just call `loadFoo()` (side-effect calls only warm the build process's cache). Pair with a service-level `primeFooCache(name, value)` that calls `cacheTouch` from the page's `$effect`. See `/benchmark/[name]`.
- **Thread `event.fetch` from every `+page.ts`** into `loadFoo(name, fetch)` — SvelteKit inlines the response into prerendered HTML/data so hydration reads from the inlined cache. Non-loader callers omit it.
- `PageLoad` annotation is mandatory on every `export const load`. `EntryGenerator` for `entries()`. `let { data }: { data: PageData } = $props()`.
- **Reactive deps via `$derived`, not initial-value capture.** `const x = data.foo` triggers the warning on re-runnable loaders; use `let x = $derived(data.foo)`.
- **Filter set seeding is one-shot** — guard with `let filtersSeeded = false` to avoid clobbering user picks on `invalidate()` re-runs.
- **Filter locally before adding a refetch.** Full registries are small; predicate-filter in `buildPasses()` rather than threading a new param into the API call.
- `redirect()` / `error()` from `@sveltejs/kit` are **throws** — never wrap in `try/catch`. Detail loaders use `.catch((e) => { if (e instanceof HttpError && e.status === 404) error(404, ...); throw e })`.

## Charts

The benchmark page's Perf×Size / Perf×Time tabs are hand-drawn SVG: `figures.ts` (`performanceSizePlot` / `performanceOverTimePlot`) returns a library-free `ScatterSpec` (points, step frontier, reference line), drawn by `ScatterChart.svelte` inside `FrontierChart.svelte` (side panel ↔ chart hover sync, click a point → pin it; tooltip links the model page). Scales/ticks live in `charts/scale.ts`. Colours are plain `var(--token)`s, so light/dark needs no wiring.

All charts are hand-drawn SVG; there is no chart library.

**Compare.** `/compare` is built from `$lib/compare.ts` (pure, unit-tested) and plain SVG/CSS:

- **Defaults.** `DEFAULT_MODELS` were picked from the live results for coverage; if the catalog lacks them (mocks), the page falls back to the top 2 of `DEFAULT_FOCUS`.
- **Across benchmarks.** `DotRows.svelte` draws one lane per model, with the Elo rating, its 95% interval and a zero-shot side column. One plot: modality groups first, then domains and retrieval skills (`groupBenchmarks` per section; `sectionOf` places added benchmarks by modality), with one heading per kind and the group name in each row's sub-line ("Law · 8 tasks"), since most groups hold one benchmark. A model without a score gets a note in its own lane ("not evaluated" / "can't encode images"); an unknown zero-shot share is a muted `?`.
- **Public vs. private tasks.** Any current benchmark with both public and private tasks (`hasHeldOutSplit`, private flags from the `/tasks` catalog and loaded summaries; default `HELD_OUT_BENCHMARK`, else the first such benchmark; `?heldout=`). Means come from per-task scores (`publicPrivateMeans`), and the check is a least-squares fit of public on held-out over all models (`heldOutFit`), not a difference: the two task sets aren't on one scale.
- **Long context.** Score by context length from LongEmbed's needle / passkey splits (`test_256` … `test_32768`, via `/tasks/{name}/scores`), with a star at each model's max tokens (`contextCurves`, `ContextLengthChart.svelte`). Task types are a radar (`RadarChart.svelte`, radius from the lowest score shown).
- **Languages.** Ranked against the field per language (`languageExtremes`), not by raw score, which mostly tracks how hard a language is.
- **Selected tasks.** Scores come from `/tasks/{name}/scores` (the task's full score, as on its page), so the picker offers the whole task catalog. The ⚠ also counts a loaded benchmark's `trainedOnTasks`, which flags related datasets the task endpoint doesn't. Task names open `TaskHoverPortal` (shared with `PerTaskTab`).
- **Tooltips + a11y.** Chart hovers use `ChartTip` (the `.chart-tip` shell in `app.css`, shared with `ScatterChart`). Each `DotRows` row is one tab stop (`role="img"`, its label reads every model); the radar and long-context charts are `role="slider"` over their spokes / lengths with an `aria-valuetext` readout, plus a visually hidden table. The tasks / details grids are ARIA tables whose rows are `display: contents`. `tests/compare-sections.e2e.ts` runs axe on the page.
- **Section nav.** At ≥ 1200 px an "On this page" column (`OnThisPage.svelte`, mteb docs style) lists the `h2[data-toc][id]` headings inside the sections, read from the DOM so sections the page skips drop out, and marks the one in view.
- **URL.** `?model=`, `?benchmark=` and `?task=` are written only once edited; `?focus=` (languages), `?types=` (task types) and `?heldout=` only when not the default.

## Theme + style system

- `src/app.css` declares per-token light/dark pairs and exposes live tokens via `light-dark(...)`. `ThemeToggle` pins `<html data-theme="light"|"dark">`; an inline `app.html` script reads `localStorage` pre-paint to avoid FOUC.
- **`--tint-*` palette** (blue / purple / green / orange / amber / pink / azure / teal, each with `-fg`) is the canonical category color set. Always use `--tint-X` instead of hardcoded hex; dark variants are pre-tuned. Per-category mappings:
  - **Model type** — dense=blue, cross-encoder=orange, late-interaction=green, sparse=amber, router=purple, hybrid=teal
  - **Task type** — Classification=blue, Clustering=orange, Pair/Multilabel=green, Reranking=amber/orange, Retrieval=purple, STS=pink, BitextMining=azure, Summarization=teal
  - **Modality** — text=teal, image=blue, audio=amber, video=purple
- **Heat-shading** on score cells uses the shared `heat(score, min, max)` in `src/lib/format.ts` (returns `color-mix(in srgb, var(--heat) <pct>%, transparent)`). Bounds via `minOf` / `maxOf`. Don't duplicate.
- Best-in-column is **bold only**, not orange — the cell already wears its heat color.
- **Pinning stays cheap:** the divider under pinned rows is an inset shadow on `tr.pin-last` (a border relaid out every table); hidden tabs pass `pinned={active && …}` so they ignore pins; Per task / Per language rows are `.no-zebra` (the class on the row keeps them out of the `:nth-child(even)` stripe rules, which otherwise restyle every row when one moves).

## Cards + sticky shelves

Overview cards (`/`, `/benchmarks`, `/tasks`, `/models`) share the **accent-rail** shape:

- `.card` is `var(--surface)` with neutral border, `16px 16px 16px 18px` padding (extra left for the rail), 12px gap. **No** top stripe, **no** gradient band.
- Rail is the shared `.accent-rail` utility (4px wide `::before` reading `--card-accent`). Per-category attribute blocks (`[data-modality]` / `[data-stype]` / `[data-type]`) set `--card-accent` + `--card-tint`. Don't reintroduce per-component `::before` copies.
- Badges read `--modality-tint` from their **own** `data-modality`, not from the card's `--card-accent` — text/image/audio/video render distinct colors.
- Layout order: `.card-head` → `.desc` (2-line clamp) → `.stats` (2×2 dl grid) → optional `.versions` (benchmark cards) → `.badges` (`margin-top: auto`).
- Benchmark cards are an `<article>` whose title link stretches over the card (`.card-main::after`), so the version links inside can sit above it; the other cards are a single `<a>`.
- Hover: `translateY(-1px)`, border tinted by `--card-accent`, `.title` color → `--card-accent`.

Sticky toolbars dock at `top: var(--header-offset, 56px)`, `z-index: 5`, `backdrop-filter: blur(14px) saturate(140%)`. `/benchmark/[name]`'s toolbar is **not** sticky — would collide with `SummaryTable`'s sticky thead.

Inside it, each block ("Model filters", "Benchmark filters") shows its most used filters and folds the rest behind "N more filters"; the fold opens by itself while a folded filter is in use, and `/models` (`flatModel`) never folds. Size sliders (`RangeSlider`) move locally and commit to the store on a 150 ms debounce / release, since each commit re-ranks the tables.

`FilterSidebar` starts folded to a labelled rail (`--sidebar-rail-width`; a floating button under 640px). Opening it sticks for the session (`sessionStorage['filters-open']`); e2e files that use the sidebar call `startWithFiltersOpen(page)` from `tests/filters.ts` in a `beforeEach`.

## Tooltip portal pattern

The `SummaryTable` column-header tooltip is **not** a child of the `<th>`. It's mounted at the `.summary` root, sibling to `.scroll`, positioned via `position: fixed` from `getBoundingClientRect()`. Why: `.scroll` has `overflow: auto` (would clip) and `<th>` is `position: sticky` with its own stacking context (the neighboring sticky Model column would paint over a fixed descendant). Mirror this pattern if a new table needs hover tips.

## Filter "all-on = filter off"

`/tasks` and `/benchmarks` seed each sidebar filter set with every available value at load. Treat `filter.size === ALL.length` as "no filter" and **skip** the `.some()` check entirely — without this, rows with empty facet arrays silently drop out (since `[].some(...)` is false). See `modalityOff` / `taskTypeOff` / `domainOff` short-circuits.

## URL state

Anything shareable / reloadable lives in the URL. `sort.svelte.ts`, `filters.svelte.ts` (microtask-debounced via `doSync()`), and `pinned.svelte.ts` (`?pin=`) all sync via `replaceState()` from `$app/navigation` — never `pushState` (filter toggles don't deserve back-history). `ShareUrlButton` just reads `page.url.href`. `updateUrl` retries on the next tick when `replaceState` throws because the router isn't ready yet (a write during hydration, e.g. dropping an unknown `?tab=`, used to leave the page on its skeleton).

## Static adapter

- `adapter-static` with `fallback: '404.html'`. `paths.base` from `BASE_PATH`. `paths.relative: false` (relative `_app/...` URLs break under HF Spaces reverse proxy).
- `kit.version.name` is the git short SHA, polled every 60s. Root layout watches `updated.current` and forces reload on next nav so deploys land without cache-clear.
- `kit.prerender.handleMissingId: 'warn'` — some in-page anchors only exist post-hydration.
- HF nginx fallback: `$uri $uri.html $uri/ /404.html`, `port_in_redirect off`, `absolute_redirect off`.

## Icons (lucide)

- **Subpath imports only**: `import Activity from 'lucide-svelte/icons/activity'`. Never the barrel import — it walks thousands of `.svelte` modules through Vite's dep optimizer.
- Wrappers (`ModalityIcon`, `ModelTypeIcon`, `SortDirIcon`) map domain → glyph in one place; other call sites import directly.
- GitHub icons stay inline `<svg>` (Lucide doesn't ship one).
- `vite.config.ts` carries `ssr.noExternal: ['lucide-svelte']` — required because the package re-imports raw `.svelte` files. Any other Svelte-component package shipping raw `.svelte` needs the same treatment.
- Lucide ships legacy Svelte 4 components; `compilerOptions.runes` opts node_modules out of runes mode so they mount fine.

## Data shape

Types in `src/lib/types.ts` match FastAPI schemas one-to-one (pydantic camelCase aliases).

- `ModelMeta`: `name`, `displayName`, `org`, `modelType`, params, embedding dim, max tokens, zero-shot %, `modalities`. Display is `org/displayName`; search matches all three.
- Benchmark: `taskTypes`, `tasks`, `languages`, `domains`, `modalities`, `numModels`.
- `TaskMeta`: `type`, `simplifiedType`, `languages`, `domains`, `modalities`, `description`, dataset metadata, `numModels`.
- `TaskMeta.mainScore` is mteb's raw metric key (`ndcg_at_10`); always display it through `fmtMetric()` (`$lib/metric.ts`). `metric.test.ts` checks the live catalog (when `PUBLIC_API_URL` is set, as in CI) against a reviewed table, so a new metric fails the test until its label is checked and added.
- `SummaryRow.btScore` / `btScoreLow` / `btScoreHigh`: Bradley-Terry score, shown as "Elo" throughout the site (Elo-like scale where the mean over all models, partial ones included, is 1000, so fully evaluated models sit above it) with 95% bootstrap interval, computed by the API over the full benchmark (`mteb/benchmarks/_bradley_terry.py`). Deliberately **not** refitted client-side: sidebar filters keep the API values. Explainer lives in `BtScoreExplainer.svelte`, shown in the score explanation dialog (`ScoreExplainer`).
- **Picked score** (`$lib/score.ts`, store `stores/score.svelte.ts`, `?score=`, default Elo): Elo / Borda / Mean (Task) / Mean (TaskType), chosen in the "Rank by" select in the benchmark page's toolbar row (with the search bar on table tabs and the X axis on Perf×Size), on every tab but Task information. The Summary table's score column header names the pick and sorts like any other header; its tooltip is the one-line `scoreInfo` plus a "Learn more" button that opens `ScoreExplainer`, a Cite-style dialog explaining each score with a worked example. The chart tabs have no Y-axis picker. `applyFilters(summary, scoreKey)` attaches `bordaPoints` to every row, re-ranks by the picked score _before_ the name search, and computes the Pareto tag over (active params, picked score). Perf×Size's x axis (`?x=total`) switches active/total params; its plotted frontier follows that axis, the table tag stays on active params. Borda on the unfiltered view is ranked from the frontend's own points too (the API's Borda rank counts partly run tasks until mteb#5712); HUME keeps its order. Rows with no score for the pick (missing results) are unranked: "–" as rank, the name greyed out (`tr.unranked`), and the model hover ends with how many tasks they miss.
- **Statistical ties (Elo only).** `rankRanges` sets `rankRange: [best, worst]` from interval overlap (the rank cell shows it under the rank; hovering it tints + brackets the rows in range). On the charts, `markTies` marks off-frontier points whose upper bound reaches the frontier at their x: light blue, a legend whose mark is the rule, the hovered one's whisker drawn up to the line, and a "Tied with it" list under the side panel's frontier. `?ci=1` (the "95% CI" switch, Elo only) draws every point's whisker.
- Summary: adds `tasksMeta: TaskMeta[]` and per-row `trainedOnTasks: string[]` (drives ⚠️ warning in `PerTaskTab`).

## Accessibility

- Icon-only buttons need `aria-label` — `title` isn't reliably announced.
- Unique per-route `<svelte:head><title>…</title>` is what SvelteKit's live-region announces on client-side nav.
- Composite widgets (`Tabs` role=tablist, `Segmented` role=radiogroup) implement the WAI-ARIA APG pattern: roving `tabindex`, keydown handlers on the wrapper, `queueMicrotask(() => buttons[next]?.focus())`. Mirror this for new tabsets.
- Post-nav focus lands on `<body>` — use `afterNavigate` + `.focus()` to land it elsewhere. Never `autofocus` (fires only on initial mount).
