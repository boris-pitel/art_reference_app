# MHz Choice — full public catalogue

The user expanded the initial eleven-series Nordic Noir import to the full public catalogue. Provider key: `mhz_choice`; website: `https://watch.mhzchoice.com/browse`. Current import: **325 titles, 314 series and eleven films**. All have genre, plot and country.

```powershell
node cli.js collect mhz_choice --limit 3
node cli.js collect mhz_choice
node cli.js validate mhz_choice
node cli.js import mhz_choice
```

Run from `movie_db`. `--refresh` bypasses the 24-hour public HTML cache. Discovery requires `data/mhz-full/browser-browse.json`: in an ordinary browser expand `/browse` until all rows load, then save `{url,checkedAt,sections:[{title,url}]}` from `#browse-component h1 a, #browse-component h2 a`, excluding duplicate “View all” links. The current index has 83 named rows plus one featured carousel (84 total), reconciled against public server-rendered metadata. Snapshot freshness limit: 24 hours. No login/playback needed.

The collector follows the A–Z index, every Browse row and nested genre/country navigation with public HTML pagination. Manifest: `data/mhz_choice_full_catalogue.json`; the old `mhz_choice_catalogue.json` is historical Nordic Noir data. Interrupted work resumes from `data/mhz-choice-cache/`. Verified empty category grids are recorded; unexpected empty pages, loops, duplicate IDs, identity mismatches and unresolved video classifications block complete exports. Trial/incomplete exports cannot be imported.

Series retain their existing collection IDs. Films use `video:ID` from the exact main-feature video, deduplicating appearances and avoiding collection/video namespace collisions. Movie pages contribute only their main feature. Direct films must be in the A–Z/film index; episodes in themed collections are excluded in favour of their represented parent series. Two ambiguous episodes have exact ID/title/parent guards and official evidence in `reviewed-video-classifications.json`. Unknown future videos require review. Dubbed provider listings remain separate versions. No title-only or cross-provider merging occurs.

`metadata.js` reads full visible plot paragraphs before Tags/Crew sections, plus flexible pipe headers, missing years, dubbed/caption fields and explicit director/cast roles. Official country/genre category membership fills three source gaps with provenance. Nordic Noir applies only to actual category members. Source typos remain unknown unless another verified provider field resolves them; an unambiguous Argentina delimiter typo is normalized with its original header retained. Provider years are not independently verified original premiere dates; platform upload/release dates are never substituted. Season counts mean available selector options. Episode runtimes/credits are not promoted to series fields.

Shared schema 3 adds `movies.content_type` (`film` or `series`) and `season_count`; legacy records default to film, and sparse reimports preserve existing types/counts. Normalized fields are `contentType` and `seasonCount`. Cards and details show Film/Series, and the Type dropdown combines with all existing filters and persists in the URL.

October 28 full snapshot: 101 collection/category indexes, 140 pagination responses; A–Z alone has 324 cards across fourteen pages. The union reconciles 385 candidates to **325 imports and sixty exclusions** (57 episodes, three promotional clips). Sixteen labelled country grids are empty. Complete means complete traversal of these observed public indexes, not every title in every regional/account catalogue. Source restrictions/expiry notices stay in descriptions; no viewing offers are inferred.

Coverage: genre/plot/country 325/325; source year 302, audio language 318, subtitles 284, director eleven and cast six. Exports: `data/mhz_choice_movies.json` and `.csv`. Pre-expansion backup: `data/movies.before-mhz-choice-full-2026-10-28.sqlite`. Verification: `data/mhz_choice_import_report.json`. Original eleven Noir IDs are preserved. Repeat imports inserted zero duplicates; metadata, integrity and foreign-key checks passed. Other providers and all 538 offers are unchanged. Browser confirmed 325 titles, 314 Series and eleven Films with genre/plot details. All 88 tests passed.
