# Match backend scoring and ranking under filters

Branch: `fix/match-backend-scoring`

When filters narrow a leaderboard, the frontend recomputes scores and ranks itself. This change makes that computation follow the backend's rules (`mteb/benchmarks/_create_table.py`).

## What changes for users

### Scores and ranks

- Ranks compare all models. Model filters and the Pareto view no longer reorder the remaining models; they hide rows and renumber the rest. Name search keeps the original ranks.
- Narrowing tasks respects how each benchmark is scored:
  - only tasks that count are used (RTEB: public tasks only);
  - the primary metric stays the benchmark's own, not always Mean (Task);
  - benchmarks with explicit sort metrics are ranked by them instead of Borda count;
  - benchmarks that weight subsets equally (HUME) are computed per subset.
- Zero-shot % and the zero-shot filter are recomputed over the visible tasks.
- Under a language filter, means average the scores a model has, and the primary metric becomes Mean (Task). Custom groups still require every score.

### Labels

- The summary table, both performance charts and the CSV export name the actual primary metric, such as Mean (Subset).
- The Rank tooltip describes the sort metric when the benchmark does not use Borda count.

### Per language tab

- Scores follow the selected tasks and languages. Requests are debounced by 300 ms when narrowed, and stale responses are ignored.
- A model gets a mean only if it has every language that any model has a score for.
- If the request fails, old scores are cleared.

### Task page

- A score requires every declared subset and split, including those no model has results for.
- In "all splits" mode, the API's score is shown.

### Colors

- Hybrid models are now green and late-interaction models teal, in both badges and table names.

## Code changes

| File                               | Change                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| `src/lib/ranking.ts` (new)         | Means, zero-shot %, Borda and metric-based ranking, renumbering, metric labels |
| `src/lib/ranking.test.ts` (new)    | Unit tests for the above and for `applyFilters`                                |
| `src/lib/stores/filters.svelte.ts` | Uses `ranking.ts`; replaces the inline aggregation and Borda code              |
| `src/lib/data/service.ts`          | `loadPerLanguage` takes a `{ tasks, languages }` scope                         |
| `src/lib/types.ts`                 | New API fields and the `SummaryMetric` type                                    |

## API dependency

The frontend reads these new fields:

- Summary: `rankedTasks`, `primaryMetric`, `sortBy`, `subsetsByTask`
- Summary rows: `scoresBySubset`
- Task scores: `requiredSubsets`, `requiredSplits`

The `/per-language` endpoint is now called with `tasks` and `languages` query parameters.

The new fields are optional, so an older API does not break the types. It will not give the same results, though: for example, ranking falls back to Borda count over all visible tasks. Deploy the matching backend first.

Note that `loadPerLanguage`'s signature changed: `fetchFn` is now the third argument.

## Verification

| Check                                       | Result                              |
| ------------------------------------------- | ----------------------------------- |
| `npm run check` (with `PUBLIC_API_URL` set) | 0 errors, 0 warnings                |
| `npx vitest run`                            | 187 tests passed in 11 files        |
| `npm run lint`                              | passed, with warnings and no errors |
| Playwright e2e and screenshot tests         | **not run**                         |
| Comparison against a live backend           | **not done**                        |
