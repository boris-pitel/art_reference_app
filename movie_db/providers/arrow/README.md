# ARROW

Public metadata collector for `https://www.arrowvideochannel.com/`, the current destination of arrow-player.com. Provider ID: `arrow`.

From `movie_db`:

```powershell
node cli.js collect arrow --limit 5
node cli.js collect arrow
node cli.js validate arrow
node cli.js import arrow
```

Trial and incomplete exports cannot be imported. Back up SQLite before import. `--refresh` bypasses the 24-hour HTTP cache; otherwise interrupted collection resumes using cached public HTML. No login, playback or subscription is required.

Discovery starts with fresh browser DOM snapshots, `data/arrow/browser-stream.json` and `browser-collections.json`, because the two index pages render subsequent sections through browser controls. Each snapshot contains `{url, checkedAt, sections:[{title,url}]}`. Visit `/stream-now` and `/collection` in the ordinary browser, expand/scroll until all sections load, and extract `#browse-component h1 a` excluding the duplicate “View all” links. In this snapshot Stream Now has 24 named rows plus one featured carousel (25 total), Collections has ten. The collector reconciles these counts against server-rendered public `data-props`, includes the featured carousel and first-page row links, and rejects missing, stale or duplicate section snapshots. Never save authentication data in snapshots.

The collector follows every public collection pagination link and nested playlist/movie link, preserving the visited-page manifest in `data/arrow_catalogue.json`. Numeric main-video IDs deduplicate repeated appearances, independently of collection IDs and watch URL aliases. Alternate videos with different IDs remain separate versions; no cross-provider or title-only merging occurs.

Movie landing pages distinguish the main-feature section from Extras. Extras are recorded as exclusions; a video known only as an extra is excluded even if it also appears in a themed collection. An explicit main-feature placement takes precedence. Cards explicitly typed as series are excluded. A generic `collection-series` CSS layout is also used by ordinary playlists and is **not** sufficient evidence of a TV series. Empty labelled playlist grids are retained as regional/source limitations, not converted into movies. Review direct-video titles and series/episode evidence before initial import.

Detail parsing checks canonical URL and numeric video identity, reads explicit production headings and structured metadata fields, and retains source evidence. Exact displayed runtime becomes seconds plus rounded display minutes. Theme membership remains in source provenance, separate from verified genres. Missing country/cast/genre/language values stay unknown. Metadata access does not establish playback rights; `offers: []` until title-specific regional/access evidence is collected.

Exports: `data/arrow_movies.json` and `.csv`; source HTML, manifests, trial/incomplete exports and reports are local ignored data. “Complete” refers to the recursively reachable public index scope in the observed catalogue, not a guarantee of every title in all regional catalogues.

October 28 snapshot: 690 visited collection/movie/series pages, 739 pagination responses; 791 candidates after structural filtering, reconciled to 696 imports and 95 detail exclusions. Production country/year known for 592; cast for 687; director, runtime, description and poster for all. Source genre/audio/subtitle lists remain unknown. Eight sparse detail pages use a matching video heading and canonical URL to verify identity against their source card; 688 verify the numeric ID directly. Exact-title duplicates: zero. The complete importer checks both expected record count and detail-exclusion reconciliation. See `data/arrow_import_report.json` for database verification.
