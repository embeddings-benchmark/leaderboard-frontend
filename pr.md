
[x] 1) agree fixed 
[x] 2) I am not sure how to exactly do that (we don't currently have those annotations, would be happy to add them but i think it is another pr). We could do latest, but I am not sure that is worth it.
[x] 3) Yes this is because we know that the models would be at least here with what we have, but agree it is better if they are at the buttom
[x] 4) Yes I agree, did you see my comment on names above? I think this a bit outside of scope here but I agree versions can be factored out and think we need to make vidore v3 and its version compatible (saw that there is a PR on it but haven't looked into it). Outside of scope here and think the fix works without, but agree that it does look especially odd.
[ ] 5) Ahh yes that should just be fixed
[x] 6) Hmm I can do you one better, I have now added such that you see the versions on each card sorted with highest first, you can click each but the card give latests (also added a test for what happens when there is a lot of versions, see screenshot). I think it looks sleek. You can also toggle between version in the benchmark menu and there will be a notice if you are not on the latest. (but yeah we should probably make a new metadata field for version, see 4)
[x] 7) Yes, now it is a dropdown, but not in the column header, I think it is a lot better
[ ] 8) Yes added a toggle-able 95% confidence interval 

2.1) Agree converted
2.2) agree, I now use:
2.3)  agree
2.4) I have changed it to a sideways version with consistent hight
2.5) agree

3.1-3.2) covered by other items



[x] 4.1) Hmm I have reworked it. Now the explanation of the metric does not appear on task information, but there is a brief discription in the info box and you can then click to learn more, which brings up a view similar to the cite buttom

hmm seems like it takes quite a while to load and swithc

progress bar on skeleton loader also seems kinda nonstandard (e.g. when switching leaderboard)
also seems like I can't switch back to a previous version while it is loading the current


I feel like it takes a second too long to pin -- would be great to optimize this if possible

---

Overal great work! Comare page looks great! I found some problems/places to improve and agent found some problems (some of them preexisting).
  
  Main points:
  1. The filter sidebar starts folded on every page that has it (`/benchmarks`, `/tasks`, `/models`, the leaderboard). I think that it should open by default on wider screens.
  2. I think we can add icons to some of benchmarks to higlight quality/good/latest vesrion etc, to have more easier visual filter
  3. `rankByScore` currently gives unscored rows consecutive ranks (BT scores, borda ranks) at the end, while mean per task/tasktype moves them to the bottom.
  4. I think we should add `v1`, `v2` of benchmark version to benchmark class in mteb directly to have a bit more validation, but I'm not sure that `v1`, `v1.1` is universal, because I still think `Viddore v3 image+textx` is more explicit `Vidore v3.1`.
  5. The active-params filter drops every model with no active-parameter count (see 8.3).
  6. Add "Show latest only" on the benchmark overview.
  7. I think selectable BT / Borda / Mean scores are a bit unituitive, because other columns in header are sort on click.
  8. We can add score dispersion in the Performance per X charts.
  
  ## 2. Home page (`/`)
  
  1. Each tile tints its spotlights in a different colour (teal, purple, blue, amber), nested inside a white card. I think we can show them as the cards from the benchmark overview page, because we don't currently use elements like this in our design.
  2. The "Spotlight" label is misleading, because cards shuffles the benchmarks with a seed after mount. I think we can drop the label, or rename (e.g. `I'm feeling lucky`) or we can choose by other metrics, e.g. recently added.
  3. "Show all N" is a small text link in the tile corner, I think we can change like in `main` with full-width "Show N more benchmarks" button under the cards. The button is easier to see.
  4. The "Show all" expanders work, but expanded entries show only a name and counts, and with all four open the tiles end at very different heights, leaving a hole.
  5. The "Also in ..." pills do not look clickable. `.pill-link` is grey text on a grey fill with no border, and only turns primary on hover. They should use the primary colour like the filter chips. The "Show all" toggle and the "+N more" button are also plain text without a border, so they should get a primary border too.
  
  ## 3. Overview pages (`/benchmarks`, `/models`, `/tasks`)
  
  1. On all overview pages (`/benchmarks`, `/models`, `/tasks`) and on the benchmark page, the filters are a thin vertical "filters" tab on the far right edge. It is easy to miss even though there is plenty of room (item 1.1).
  2. 85 benchmarks are shown sorted by model count, with v1 and v2 side by side. Only the v1 cards carry a "Newer version" chip, so a "latest only" toggle (item 1.6) would drop the old versions cleanly.
  
  ## 4. Benchmark page
  
  1. The hero shows "MODELS 0" while the scores load and only then "197". A placeholder such as "-" or a skeleton would avoid the false zero.
  2. Long model names wrap to two or three lines, and the PARETO tag wraps with them, so row heights vary. A small marker in the rank column, or a dot before the name, would keep rows even.
  3. (Old problem, but I spammed with releases and seems we need to fix this) The experiment-variant chip next to a model name (`.variant-chip` in `ModelCellName.svelte`) has `white-space: nowrap` and no maximum width, so a long variant label overflows the model column (limited to 280px). It needs to wrap, or be limited to the column width with an ellipsis and the full text in the tooltip, as the chip already has a `title`.
  4. (Old problem) The sidebar shows "Task type 0/0" on ViDoRe v3, with an empty task-type list. The cause is in the data: `/v1/benchmarks/ViDoRe(v3)/scores` returns `taskTypes: []` (see 9.1).
  5. (Existing problem) `src/routes/benchmark/[name]/+page.svelte:94` (important): opening a benchmark with an unknown `?tab=` (for example `?tab=per_task` or `?tab=abs`) leaves the page on the loading skeleton forever.
  6. The only explanation of the BT score ("How is the BT score computed?") is a collapsed section on the Task information tab. BT is the default score on the Summary tab, so most people never see it. The BT Score column header on the Summary tab could link to it.
  
  ## 5. Performance per X charts
  
  1. The legend does not say what grey and blue points mean, and there is no hint that points are clickable to pin.
  2. On the Performance per X charts on `MTEB(Multilingual, v2.1)` the "Borda cound" axis title overlaps the y axis tick labels. In my screenshots the rotated title sits only a few pixels from labels such as "1,700", so wider labels will collide with it. `ScatterChart.svelte` needs a left margin that fits the widest label, or the title should be placed from the measured label width.
  3. Performance over Time tab: Some points are diamonds, and nothing explains why.
  4. Score dispersion (item 1.8): whiskers per point for BT: faint by default, full strength on hover and for pinned models. Toggle in the URL. Tooltip shows `1182 (1165-1199)`. Optional: shade the area between the frontier drawn from every model's lower bound and the one drawn from every upper bound, so a wide band shows that the frontier position is uncertain. This is harder to read than whiskers, so it could be left out.
  5. Possible follow-up: if a whisker overlaps the frontier line, the model may be statistically tied with its neighbours. The tooltip could say so.
  
  ## 6. Model page (`/models/[...name]`)
  
  1. Existing problem, but we can fix with tags/better handling. Model detail page (`/models/Qwen/Qwen3-Embedding-8B`): the benchmark rows have no version tags, so the same name appears several times (Multilingual three times, English, European, Korean and Japanese twice, plus repeated Chemical, Russian and Persian rows). This is item 1.4 in practice.
  2. The same table shows Mean (Task) and Mean (TaskType) but never the BT score, while the rank column is BT-based.
  
  ## 7. Compare page (`/compare`)
  
  1. The page scrolls horizontally: `scrollWidth` is 1565 against a 1440 viewport. The cause is the visually hidden tables behind the radar and long-context charts (`RadarChart.svelte:160` and `ContextLengthChart.svelte:214` use `<table class="sr-only">`).
  2. In "Across benchmarks", the "not evaluated" and "can't encode images" notes overlap the dots in the same lane and are clipped (for example "not evaluatec"). Repeating the model name before each note makes them long.
  3. The page is about 4500 px tall with nine sections and no in-page navigation. A sticky section nav, or collapsing the lower sections, would help.
  4. The public vs private panel says "-0.7 from the line" without units.
  5. The Task types radar collapses when the selected benchmark has only one task type (for example ViDoRe v3, whose tasks are all retrieval).
  
  ## 8. Scores, ranking and filters
  
  1. The picker itself is unintuitive, because the other header controls sort on click while this one is a dropdown (item 1.7).
  2. `src/lib/components/ModelHoverPortal.svelte:64`: the hover tip's Pareto row ignores the picked score. `paretoStatus(row, paretoModels)` is called without a score, so `paretoStatus` falls back to its default, Mean (Task), while the frontier set uses the picked score. The tip is used by the Summary, Per task and Per language tabs. With BT picked, it can show "-" or "No" for a model the table tags as Pareto. Fix: pass a `paretoScore` built from `scoreFn(scoreKey)`, as the CSV export in the benchmark page already does.
  3. `src/lib/stores/filters.svelte.ts:285-293` (nit): `hydrateFromUrl` switches the active-size filter on (`activeSizeActive = true`) whenever `minActive` or `maxActive` is present, even if no bound parses. `?minActive=abc` leaves the default bounds but still turns the filter on, which hides models with no active-parameter count. An empty `?maxActive=` is worse: `Number('')` is 0, so the upper bound becomes 0 and almost every model disappears. This is the cause of item 1.5 for shared links. `minSize` / `maxSize` have the same pattern. Fix: only enable the filter when a bound parsed as a non-empty finite number.
  4. `src/lib/score.ts:158` (nit): in `rankByScore`, rows without a value get `rank = i + 1`, so each one gets its own consecutive rank at the end (the doc comment says they go last in incoming order). Under Mean (Task), 30 models with a null mean get ranks N+1 to N+30 instead of a shared or blank rank (item 1.3).
  
  ## 9. Data issues (for mteb)
  
  1. The `/scores` summary for `ViDoRe(v3)` returns an empty `taskTypes` list, although `/benchmarks` lists `DocumentUnderstanding` for it (see 4.4). The summary should carry the same task types as the benchmark entry.
