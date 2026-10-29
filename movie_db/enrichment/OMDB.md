# OMDb extended plots

Store `OMDB_API_KEY=...` in `movie_db/.env` (ignored by Git), or set that environment variable. Never put the key in a command argument, report, screenshot, or tracked file. The server does not serve `.env`, and the browser never receives the key. Requests use HTTPS.

From `movie_db`:

```powershell
node enrichment/omdb.js --limit 20
node enrichment/omdb.js --limit 20 --apply
node enrichment/omdb.js --provider criterion --limit 20
```

The trial chooses up to twenty titles with missing/short descriptions (under 180 characters), a known year and director, distributed across providers. Existing OMDb plots are excluded. Requests ask for `plot=full`. Only exact normalized title/year/type matches with every listed director confirmed are accepted. Alias, translation, year and director mismatches require review. A plot must be longer than the current description; a full-plot request may still return a short or unavailable plot.

Preview before applying. Apply backs up SQLite, then saves verified plots separately in `movie_plots`, including IMDb ID, OMDb source URL, retrieval time and matching evidence. Provider descriptions and existing extended plots are preserved. Responses, including unmatched results, are cached without the API key under ignored `data/enrichment-cache/omdb`. Rerunning preview/apply reuses those cached responses. Connection failures can be retried without repeating completed network requests; authentication/daily-limit errors stop the run. Cached unresolved candidates can appear in later batches, so the batch limit is not necessarily a count of new network requests. Timestamped reports and review reasons are in ignored `data/omdb`.

The app shows these plots in a collapsed spoiler-labelled section with OMDb/CC BY-NC 4.0 attribution. General text search includes them. Restart the server after server-code changes. OMDb is separate from IMDb; the IMDb ID identifies the work, not the text supplier. Semantic search remains a separate feature.
