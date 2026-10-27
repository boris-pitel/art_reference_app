# Movie catalogue pipeline

Requires Node.js 22.13+ (built-in SQLite) and PowerShell 7 for Klassiki collection. No npm dependencies. This project is isolated from the existing art reference app.

Generated exports and SQLite databases under `data/` are local files excluded from Git. After a fresh checkout, run collection and then import to recreate them.

## Run

From this directory:

```powershell
# Fetch the public library and enrich film details (network needed).
node cli.js collect klassiki
# Validate the existing export offline.
node cli.js validate klassiki
# Import into data/movies.sqlite; repeat imports update records.
node cli.js import klassiki
# Alternate files (paths relative to working directory).
node cli.js import klassiki --input data/klassiki_movies.json --db data/movies.sqlite
# Run tests against in-memory databases.
node --test
```

The original export_klassiki.ps1 and enrich_klassiki.ps1 remain compatibility wrappers. Collect regenerates CSV/JSON; import updates SQLite separately. List collection alone resets detail fields, so always run enrichment afterward.

## Add a provider

Provider-specific work lives under providers/klassiki/. Shared validation and database import live under core/. The adapter registry is providers/index.js.

Add a provider folder with index.js exporting provider (id, name, website), inputFile, and normalize(rawRecord). Register it in providers/index.js. To use CLI collection, add collect.ps1 and enrich.ps1 to that folder. These scripts implement the provider's own site/API access. Database and import code need no changes.

Alternatively, import any provider's already normalized JSON array:

```powershell
node cli.js import another-provider --canonical --input path/to/movies.json
```

Normalized record example:

```json
{
  "providerId": "another-provider",
  "providerMovieId": "stable-id",
  "title": "Movie title",
  "year": 2024,
  "director": null,
  "country": null,
  "cast": null,
  "languageSubtitles": null,
  "runtimeMinutes": null,
  "posterUrl": null,
  "description": null,
  "detailsStatus": "ok",
  "watchUrl": "https://example.com/watch/movie",
  "sourceUrl": "https://example.com/movie",
  "checkedAt": "2026-10-27T00:00:00Z",
  "offers": []
}
```

Unknown optional values use null. Offers must contain only verified observations, each with countryCode (two uppercase letters), accessType (subscription, rent, buy, free, or ads), and url. An empty array means no verified offers in this snapshot, not worldwide unavailability. Offers replace existing observations for the listing, so adapters must supply complete observations rather than partial patches.

## Storage

Tables: providers, movies, provider_movies, availability. Provider listings are unique by provider ID and provider movie ID. Reimports update existing records; older snapshots are skipped. Missing optional metadata preserves stored values. Validation runs before writes; a transaction rolls back the whole import on failure. Records absent from subsequent batches are retained rather than marked unavailable.

Cross-provider matching is not automatic: matching titles and years can refer to different works. A later shared external ID or reviewed match can link provider listings to the same movie. Duplicate prevention currently applies within each provider.

Schema version 1 uses SQLite user_version. Future schema changes belong in migrations in core/database.js. Collection and normalized records are independent of storage. Moving to PostgreSQL requires a new storage implementation, schema migration, and data transfer, rather than only a connection-string change.

## Klassiki snapshot

Source: https://klassiki.online/library/. Initial export: 186 titles with descriptions/poster URLs; 180 with structured year/director/country. Six entries link to shared short-film collections. Description preserves the public overview and credits. Blanks mean no confidently parsed value. Runtime comes only from explicit description text, never bonus video durations. Country means production origin, not streaming territory.

Public catalogue membership does not guarantee current playability. Regional availability remains unverified, so Klassiki currently creates no availability rows. Generic site notices are not title-specific evidence. Legacy VHX watch links are preserved; enrichment uses the current public films hostname. No videos or subscriber-only content are collected. Enrichment failures are recorded in data/enrichment_errors.json.
