# Indexed director catalogue

`directors` stores stable IDs, display names, unique normalized name keys, and film-record counts. `movie_directors` links film records to directors, preserving credit order. The original `movies.director` credit remains unchanged. Names are grouped using the same accent/punctuation normalization as the existing search, rather than external person IDs; this does not resolve different people who share the same name.

Indexes cover display names, normalized name keys, reverse film links, and `director_search_terms` (normalized full-name/surname suffixes). Suggestions use indexed prefix ranges first, with substring fallback. Exact selected-director searches use the film links before applying other filters. This removes the old name-directory cache build and avoids parsing every film credit for exact director filters.

`ensureDirectors` creates the schema and queues a one-time migration. `syncDirectors` processes queued credits transactionally. Main imports synchronize before their commit; SQL triggers queue inserts and credit edits made through other SQLite connections. Startup and director lookups drain that queue. Deletes remove links immediately, including writers with foreign keys disabled. Link triggers maintain counts; orphan names remain available for stable IDs but do not appear in suggestions.

The migration is additive and repeatable. Original credits were fingerprinted before and after the live migration and matched. Initial migration processed 144,922 records, created 73,867 active director entries and 183,725 links; link foreign-key checks passed. Direct first lookup tests: Wajda 37 ms, Berg 8 ms, Fellini 32 ms, Agnès Varda 32 ms. These timings measure lookup work, not network latency or unrelated server load.
