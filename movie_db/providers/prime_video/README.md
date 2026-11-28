# Prime Video US / Amazon Video

Read-only refresh pilot: `node providers/prime_video/refresh-pilot.js` checks a fresh sample of 100 popular, dated films against current per-title US offers and the live catalogue. Results and timings are saved to `output/prime-refresh-pilot.json`. It distinguishes offer changes, existing catalogue identities, uncertain title/year matches and potential new films. It does not import, delete, mark unavailable, overwrite the full provider export, or claim exhaustive coverage. A title newly discovered in Frame is not necessarily newly added to Amazon. Samples must never be used to infer catalogue removals.

This adapter uses TMDB discovery and per-title US watch-provider data supplied by JustWatch. It is not a direct or exhaustive Amazon catalogue export. Access links open TMDB's regional watch page, which supplies provider links; TMDB does not provide full Amazon deep links or rental prices through this API.

Access options stay distinct:

- Amazon Prime Video (9) and Amazon Prime Video with Ads (2100): included subscription access.
- Amazon Video (10): rent and buy.
- Named Amazon Channels: an extra channel subscription, never assumed included with Prime.
- Free-with-ads provider (613) and non-Amazon offers are excluded from this import.

Provider identities are refreshed from the public movie/TV provider lists, then every title is checked against its own US offer snapshot. Titles with no qualifying offer are recorded as exclusions. Availability can change; check access and current prices through the watch link. JustWatch and TMDB attribution is included in the app's Data credits section.

```
node cli.js collect prime_video --limit 100 --seed movie:424 --apply
node cli.js collect prime_video
node cli.js validate prime_video
node cli.js import prime_video
node providers/prime_video/backfill.js
```

`--limit` writes a clearly marked sample. `--apply` imports validated rows incrementally every 50 titles, after a SQLite backup; it can be used for an explicit trial or a full collection. The regular `import` command requires the fully reconciled export and rejects samples/incomplete files. Imports use stable namespaced `movie:ID` / `tv:ID` identities and preserve To Watch. Core availability rows retain ordinary subscription/rent/buy, and `provider_access_options` stores detailed provider names and separate extra-subscription access. Multiple access options never duplicate a film within this provider. Existing other-provider records are not merged automatically.

Full discovery partitions a release-date/first-air-date traversal window of 1800–2200 until each query is below 450 pages, avoiding TMDB's 500-page limit and capped total counts. Partitions are contiguous and nonoverlapping, and counts and IDs must reconcile. Only titles released/first aired by the collection date are retained. Future-only partitions are skipped without querying, because TMDB can silently ignore far-future date filters. Future-dated entries in mixed partitions are counted and excluded from scope. **Undated titles are also outside this full-discovery scope**; coverage also depends on TMDB/JustWatch. If availability changes during paging, discovery fails rather than claiming completion. `--refresh` bypasses the one-day source cache. Discovery manifests and raw API response caches are local under `data/`.

Collection is resumable from a one-day cache and uses 400 ms spacing, bounded retry/backoff and a 150,000-request ceiling. It uses TMDB credentials from the ignored `.env`; no OMDb calls or allowance are used. A lock prevents concurrent Prime collectors. `data/prime_video_progress.json` and `data/prime_video_backfill_status.json` record progress. The full background wrapper collects/imports and then rebuilds I-search. Previously indexed records remain searchable while collection runs; new title embeddings appear after indexing.

Metadata (plot, genres, production countries, cast, director roles, languages, keywords) comes directly from the same verified TMDB identity. TV uses aggregate credits and available season metadata, with no film-style total runtime inferred from episode runtimes. Keywords are also stored in the generic source-attributed subject table.
