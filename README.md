# MTEB Leaderboard

SvelteKit + TypeScript + Svelte 5 (runes) frontend for the
[mteb](https://github.com/embeddings-benchmark/mteb) leaderboard. Talks to the
mteb FastAPI service (branch `api`, source under `mteb/api/`) at runtime;
deployed as a static bundle to a Hugging Face Space and to GitHub Pages.

## Live deployments

- **Hugging Face Space:** https://mteb-leaderboard.hf.space
- **GitHub Pages mirror:** https://embeddings-benchmark.github.io/leaderboardv2

## Develop

```sh
make dev              # vite dev on http://localhost:5173
make check            # svelte-kit sync && svelte-check
make lint             # prettier --check . && eslint . && stylelint
make format           # prettier --write .
make test             # build + Playwright e2e
make test-ui          # interactive Playwright UI
make build            # vite build for local serving
make deploy-build     # BASE_PATH=/leaderboardv2 build (matches CI)
make preview          # serve build/ on http://localhost:4173
```

### Environment

| Var                  | When set                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_API_URL`     | **Required.** Points at the mteb FastAPI base (e.g. `http://localhost:8000`). Inlined at build time. Loaders throw a clear error when unset.               |
| `PUBLIC_SITE_URL`    | Canonical origin baked into prerendered OG / canonical-link tags. Without it, SvelteKit's prerender placeholder ends up in the HTML.                       |
| `BASE_PATH`          | Path prefix for the build. Empty for the Space, `/leaderboardv2` for GitHub Pages.                                                                         |
| `BUILD_NO_PRERENDER` | Opt-out for local fast builds. `BUILD_NO_PRERENDER=1 npm run build` skips the prerender phase entirely. CI never sets this — production always prerenders. |

```sh
# Normal dev — talk to a local mteb FastAPI
echo 'PUBLIC_API_URL=http://localhost:8000' > .env.local

# Fast local build, no backend hit during prerender
BUILD_NO_PRERENDER=1 npm run build
```

There is no offline mock mode — `PUBLIC_API_URL` is mandatory and every
loader fails loudly when the backend is unreachable.

## Routes

| Route                                     | Purpose                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------- |
| `/`                                       | Home — category menu of benchmark cards                                   |
| `/benchmarks`                             | Full benchmark catalog, sidebar filters (Modality / Task type / Domain)   |
| `/benchmark/[name]`                       | Per-benchmark detail: hero + 6 tabs (Summary / Perf×Size / Perf×Time / …) |
| `/models` + `/models/[...name=modelName]` | Model index + detail. The matcher enforces the HF `org/name` shape.       |
| `/tasks` + `/tasks/[name]`                | Task index + detail                                                       |
| `/compare`                                | Side-by-side comparison of up to 4 models                                 |

Detail routes prerender the hero card eagerly and fetch the heavy scores
table client-side after hydration, so the build stays fast and HTML files
stay small. A miss on any detail slug throws `error(404, ...)`; the root
`+error.svelte` renders the message.

## Architecture

See [CLAUDE.md](./CLAUDE.md) for the data flow, store conventions, theme
system, sticky-shelf / floating-action patterns, and shared component
catalogue (`SearchInput`, `SortDirIcon`, `ScrollToTopButton`,
`ShareUrlButton`, `FilterSidebar`, `SummaryTable`, etc.).

## Deploy

- **Hugging Face Space** — `Dockerfile` at the repo root runs the SvelteKit
  build and serves the static bundle via `nginx-unprivileged` on port 7860.
  `PUBLIC_API_URL` / `PUBLIC_SITE_URL` are set as `Dockerfile` `ENV`.
  After publishing `:latest` from `main`, the Docker workflow requests a
  factory rebuild of `mteb/leaderboard` so the Space pulls the new image.
  Configure the `HF_TOKEN` Actions secret with write access to that Space.
  A missing token or failed request fails the workflow after publication.
- **GitHub Pages** — `.github/workflows/deploy.yml` runs `make deploy-build`
  (sets `BASE_PATH=/leaderboardv2`) and uploads `build/`. PR builds run the
  same prerender (no `BUILD_NO_PRERENDER`) so the live data path is exercised.

The backend's `leaderboard_refresh.yaml` workflow waits until `/health`
reports the published build ID, then uses `gh workflow run` to start
`deploy.yml` and `docker.yml` on `main`. Both workflows also run daily at
09:00 UTC.

### Configure the backend's GitHub token

1. In your personal GitHub settings, [generate a fine-grained token](https://github.com/settings/personal-access-tokens/new).
   Give it a name and choose an expiration date.
2. Set **Resource owner** to `embeddings-benchmark`. Under **Only select repositories**,
   select `leaderboard-frontend` alone.
3. Under **Repository permissions**, grant **Actions → Read and write**.
   [Starting a workflow requires write access](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event).
   Leave other permissions at their defaults.
4. Generate the token and save it as `LEADERBOARD_FRONTEND_TOKEN` in the
   [backend repository's Actions secrets](https://github.com/embeddings-benchmark/mteb/settings/secrets/actions/new).
   If the token is pending, an organization owner must approve it before use.

## License

See [LICENSE](./LICENSE).
