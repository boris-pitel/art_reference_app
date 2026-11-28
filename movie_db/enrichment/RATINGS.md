# Public movie ratings

Frame displays **TMDB community ratings**, separate from personal opinions and similarity scores. Numeric ratings use a 0–10 scale and include vote counts. Details link to the source and show the snapshot date. Zero votes display as not rated; a missing identity or snapshot displays as unavailable.

Ratings are stored in `movie_ratings` in the catalogue database, keyed by the typed TMDB identifier (`movie:123` or `tv:123`). They are joined only through existing verified `movie_external_ids`; no title-only guessing is used. Provider aliases share a rating when they share the verified identity. Conflicting identities within a group yield no rating. Remakes and film/series IDs remain separate.

Run `npm run import:ratings` to recover ratings from existing TMDB response caches in `data/enrichment-cache/tmdb`, `data/prime_video-cache`, `data/netflix-cache`, and `data/azbyka-tmdb-cache`. This command makes **no network requests** and consumes no OpenSubtitles quota. It reads files with four concurrent readers at below-normal scheduling priority, retains only catalogue-matched IDs, and uses the latest cached observation for each ID. Progress is recorded in `data/ratings/import-status.json`. The original observation date is preserved; importing an old cache does not make its ratings current.

Validated records are committed in small batches. Repeat imports are idempotent and cannot replace a newer observation with an older cache. Failed or corrupt cache files are counted rather than used as data. A failed write retains completed batches and can be resumed by rerunning the command. Future successful TMDB metadata enrichment also persists supplied rating snapshots in its existing transaction.

The app reads stored ratings locally; browsing does not request live ratings. Displayed ratings do not enter I-search embeddings, similarity ranking, filters or sort order. Rating refresh scheduling is not installed by this change.

TMDB is the initial source because the catalogue already has extensive verified TMDB identities and cached responses. IMDb ratings are not imported by this feature. See [TMDB's API and attribution requirements](https://developer.themoviedb.org/docs/faq). Frame's Data credits include the TMDB logo, source link and required notice.
