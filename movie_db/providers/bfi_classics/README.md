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
