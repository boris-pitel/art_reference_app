# BFI Player Classics

Collect public video listings from the paginated collection index, initial Browse sections, and nested collections. Follow collection pagination, visit each collection URL once (including cyclic references), and deduplicate videos by numeric provider video ID while retaining collection links.

Run from the repository root:

```
node movie_db/cli.js collect bfi_classics --limit 8
node movie_db/cli.js collect bfi_classics
node movie_db/cli.js validate bfi_classics
node movie_db/cli.js import bfi_classics
```

Full exports are saved in `movie_db/data/bfi_classics_movies.json` and `.csv`. Trials and incomplete collections cannot be imported. Collection discovery is cached for one hour and details for 24 hours; `--refresh` bypasses both. Completeness applies to the public collection graph, not an independently verified global catalogue total. Video entries may include shorts and episodes.

Metadata comes from public detail pages and listing durations. Missing fields stay unknown. Playback, geographic access, pricing, and subscription availability are unverified; no availability offers are created. This provider is separate from the deferred UK BFI Player service.

Collection also checks official bfi.org.uk film-release Credits through the shared `bfi_releases` enrichment adapter. Verified country values appear in both JSON and CSV, with source URLs, credits, original production dates and matching evidence in JSON `rawSource.enrichment`. This does not replace a catalogue restoration/release year with an original production year. Additional-source errors are reported separately in the envelope's `enrichment` status. See `../../enrichment/README.md` for matching and coverage limits and for enriching an already imported catalogue.

Add `--enrich-film-records` to collection to also search BFI's broader film catalogue for remaining countries. This adds cached per-film requests, retains structured production-country evidence under `rawSource.enrichment.bfi_films`, and reports its results in `enrichment.filmRecords`. For an existing SQLite catalogue, use `node movie_db/cli.js enrich bfi_classics --source bfi_films --fields country --apply` from the repository root.
