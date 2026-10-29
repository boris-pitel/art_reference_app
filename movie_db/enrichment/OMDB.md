# OMDb extended plots

Store `OMDB_API_KEY=...` in `movie_db/.env` (ignored by Git), or set that environment variable. Never put the key in a command argument, report, screenshot, or tracked file. The server does not serve `.env`, and the browser never receives the key. Requests use HTTPS.

From `movie_db`:

```powershell
node enrichment/omdb.js --limit 20
node enrichment/omdb.js --limit 20 --apply
node enrichment/omdb.js --provider criterion --limit 20
```

The trial chooses up to twenty titles with missing/short descriptions (under 180 characters), a known year and director, distributed across providers. Existing OMDb plots are excluded. Requests ask for `plot=full`. Matching requires the title (or a documented alias), year, type and all listed directors. Standard Latin transliterations, including Polish ł/l, are normalized. A plot must be longer than the current description; a full-plot request may still return a short or unavailable plot.

Preview before applying. Apply backs up SQLite, then saves verified plots separately in `movie_plots`, including IMDb ID, OMDb source URL, retrieval time and matching evidence. Provider descriptions and existing extended plots are preserved. Responses, including unmatched results, are cached without the API key under ignored `data/enrichment-cache/omdb`. Rerunning preview/apply reuses those cached responses. Connection failures can be retried without repeating completed network requests; authentication/daily-limit errors stop the run. Cached unresolved candidates can appear in later batches, so the batch limit is not necessarily a count of new network requests. Timestamped reports and review reasons are in ignored `data/omdb`.

The app shows these plots in a collapsed spoiler-labelled section with OMDb/CC BY-NC 4.0 attribution. General text search includes them. Restart the server after server-code changes. OMDb is separate from IMDb; the IMDb ID identifies the work, not the text supplier. Semantic search remains a separate feature.

## Retrying a reviewed batch

```powershell
node enrichment/retry-plots.js --report data/omdb/unresolved-audit.json
node enrichment/retry-plots.js --report data/omdb/unresolved-audit.json --apply
```

The report supplies the exact movie IDs to revisit; the retry does not expand to a new batch. It tries saved IMDb IDs first, original titles in canonical provider exports, bracketed title variants and bounded candidate search (at most five candidate-ID lookups). A cached successful request is reused. A single title is not enough evidence: returned year/type/directors are still checked, and conflicting verified identities require review.

`reviewed-plot-matches.json` contains explicit per-provider exceptions, guarded by expected title, year and director. Year differences are allowed only with a documented source and official-page verification or a recorded manual review date. This is not a general ±1-year tolerance. A year-review date records a human source review; it does not claim a fresh successful HTTP retrieval. Official source pages can be unavailable even when indexed evidence was reviewed previously. Failures are retained as `officialError` in the report.

Official fallback summaries are reviewed paraphrases, not generated guesses. Before saving, the workflow checks the configured public page for the expected film/date/filmmaker evidence. It caches that response and stores the source URL, retrieval date and verification method. Summaries about cycles describe the complete cycle rather than borrowing a component plot. Unconfigured films remain unresolved; adding new reviewed sources requires actual research.

`movie_external_ids` retains verified IMDb identities independently of plot availability. `movie_plots.imdb_id` becomes nullable for official-source records with no verified IMDb ID. The transactional migration preserves prior plots; existing OMDb plot IDs are retained in the identity table. Each applied batch has a SQLite backup. Original provider metadata is never changed. Repeat saves are idempotent and conflicting saved identities cause rollback.

The UI credits official summaries to their actual source, while OMDb text retains its OMDb/license attribution. Official-source summaries do not inherit OMDb attribution or licensing. Reports list every attempt, failed identity check, source failure, recovered plot and still-unresolved title under `data/omdb/retry-*.json`.

## Broader batches and the daily request allowance

```powershell
node enrichment/bulk-plots.js --apply --limit 500 --requests 500
```

Bulk selection prioritizes missing/short descriptions, shares work across providers, skips existing extended plots and unchanged previously attempted records, and uses the improved alias/candidate workflow. Official fallbacks still require configured reviewed sources; the batch does not invent summaries. Each finished title is applied transactionally and checkpointed, with a backup taken before the batch. Requests happen outside DB transactions. Reports are `data/omdb/bulk-*.json`; `bulk-progress.json` tracks title fingerprints so a later run resumes unattempted work. A changed title/year/director/type/description becomes eligible again. The next pending title is not marked complete if a request budget or service error interrupts it.

All production OMDb adapters share the key-free ledger `data/enrichment-cache/omdb-usage.json`. It enforces at most 1,000 accounted requests in a rolling 24-hour window, which is conservative when the provider's reset timezone is unknown. The first initialization reserves 500 requests for earlier, untracked usage; that is an allowance reservation, not a measured usage count. Actual new requests are recorded before transmission (including failed requests), and cache hits do not consume requests. A file lock prevents concurrent workers from bypassing the counter. Restarting does not reset usage. The per-batch request budget is separate and includes title, ID and candidate-search calls. Service limits can still stop a run if the same API key is used outside this app; the ledger cannot observe external usage. Never delete/reset the ledger to bypass a provider limit.

The bulk command saves completed titles even when a later request reaches the local or provider allowance. It stops rather than scheduling or automatically restarting another batch. Existing title descriptions, provider metadata, availability and watchlist records are preserved.
