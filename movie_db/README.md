# Movie catalogue pipeline

Requires Node.js 22.16+ (built-in SQLite and backups) and PowerShell 7 for Klassiki collection. Intelligent search uses a pinned local Transformers.js runtime; run `npm ci` once. This project is isolated from the existing art reference app.

Generated exports and SQLite databases under `data/` are local files excluded from Git. After a fresh checkout, run collection and then import to recreate them.

## Run

Start the local browsing app with `npm start` from this directory, then open http://127.0.0.1:4318. Stop it with Ctrl+C. Set `PORT` to use a different port. The app reads the catalogue and saves your To Watch selections in the same SQLite database. It listens only on this computer. Install dependencies with `npm ci` before starting the app.

The app supports poster browsing, title-only text search and semantic I-search across plots and metadata, provider/production-country/year filters, sorting by title, release year or catalogue check date, and film details with provider watch links. Filter selections are saved in the URL. Use the List selector to switch between All titles and To Watch. Add or remove titles with the To Watch button on a card or in its details; the list count updates immediately. The list works with all other filters and sorting, prevents duplicate entries, and survives browser/app restarts. Selections belong to the email address verified by Cloudflare Access. Each person has a private list, including Browse and I-search list filters. Direct localhost access uses the configured local owner (Boris by default). The original shared list is copied to that owner once and retained in the legacy table for recovery. Personal lists remain separate from provider metadata and are included when backing up `data/movies.sqlite`. Cloudflare JWT signatures, issuer, audience and expiry are checked using the team public keys. Optional server environment overrides are documented in `.env.example`. Images and optional fonts load from their external hosts; catalogue data remains local. Missing images have title fallbacks. Regional availability is shown only when verified offers exist.

A separate director search supports partial, case/accent-insensitive names and combines with the other filters. Missing production countries display as `unknown`, which is available in the country dropdown. Stored `unknown` values remain eligible for future enrichment.

More filters → Spoken language selects recorded spoken-language metadata, independently
of production country and subtitles. Multilingual films match any listed language;
verified aliases share their known language metadata. Choose Not listed for missing
metadata. The `language` URL parameter supports shared links, I-search, similar-film
filters, category bulk additions and search history. Provider audio editions can
differ from the film metadata. No country-based language inference or new AI call
is used. For example: `https://movies.painterreference.com/?language=Russian`.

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

## Enrich missing movie metadata

Shared enrichment works independently of provider collectors. Preview missing production countries using Wikidata, then apply verified matches:

```powershell
node cli.js enrich bfi_classics --fields country
node cli.js enrich bfi_classics --fields country --apply
```

Use another provider ID to run the same enrichment for its missing values. Existing fields are preserved, uncertain matches stay unknown, and source evidence is retained separately from provider exports. Applying changes creates a SQLite backup. See [the enrichment workflow](enrichment/README.md) for matching rules, reports, caching, and adding more fields or sources.

## Add a provider

MHz Choice supports `node cli.js collect mhz_choice`, `validate mhz_choice`, and `import mhz_choice`. Collection covers the full public Browse/A–Z catalogue, currently 314 series and eleven films, all with genre and plot. A fresh browser Browse snapshot is required before source refresh. Each series appears once; episodes/promos are excluded. Schema 3 adds optional `contentType` (`film`/`series`) and `seasonCount`; older records default to film, and sparse refreshes preserve existing values. Cards/details label the type, with a dedicated Type filter. See [the MHz Choice workflow](providers/mhz_choice/README.md).

ARROW supports `node cli.js collect arrow`, `node cli.js validate arrow`, and `node cli.js import arrow`. Discovery requires fresh browser index snapshots; paginated collection traversal and detail retrieval then use public HTML with resumable caching. See [the ARROW workflow](providers/arrow/README.md) for snapshots, film/extra/series exclusions, complete-export guards and regional limits. Filmin Portugal's separate saved-snapshot workflow is documented in [its adapter README](providers/filmin_pt/README.md).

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

IZZY film categories support `node cli.js collect izzy`, `node cli.js validate izzy`, and `node cli.js import izzy`. See [the IZZY workflow](providers/izzy/README.md) for collection/extra handling and source metadata limits. Country is unknown unless explicitly supplied or later enriched through a verified match.

35mm.online supports `node cli.js collect 35mm`, `node cli.js validate 35mm`, and `node cli.js import 35mm`. See [the 35mm workflow](providers/35mm/README.md) for the feature/documentary/animation scope, cached retries, exclusions and official title fallback. Other programme and audio categories are not collected.

DAFilms Americas uses the same shared import pipeline:

```powershell
node cli.js collect dafilms
node cli.js validate dafilms
node cli.js import dafilms
```

See [the DAFilms workflow](providers/dafilms/README.md) for full pagination checks, resumable HTML caching, JSON/CSV exports and trial options. Americas catalogue membership is retained separately from unverified country-specific playback rights.

Tables: providers, movies, provider_movies, availability. Provider listings are unique by provider ID and provider movie ID. Reimports update existing records; older snapshots are skipped. Missing optional metadata preserves stored values. Validation runs before writes; a transaction rolls back the whole import on failure. Records absent from subsequent batches are retained rather than marked unavailable.

Cross-provider matching is not automatic: matching titles and years can refer to different works. A later shared external ID or reviewed match can link provider listings to the same movie. Duplicate prevention currently applies within each provider.

Schema version 2 uses SQLite user_version. Existing version 1 databases migrate automatically when opened by the importer, preserving records and adding exact duration seconds, genres, spoken languages, and separate subtitle information. Future schema changes belong in migrations in core/database.js. Collection and normalized records are independent of storage. Moving to PostgreSQL requires a new storage implementation, schema migration, and data transfer, rather than only a connection-string change.

## Criterion Channel

```powershell
# Trial: traverse the catalogue and enrich 12 titles spread across it.
node cli.js collect criterion --limit 12
node cli.js validate criterion --input data/criterion_sample.json
# Full public catalogue and details; checkpoints allow interrupted runs to resume.
node cli.js collect criterion
node cli.js validate criterion
node cli.js import criterion
```

Full exports are `data/criterion_movies.json` (an envelope containing records, completeness and source metadata) and `data/criterion_movies.csv`. Trial exports are separate and cannot be imported. Failures write `data/criterion_incomplete.json` without replacing the last successful export. Per-film checkpoints in `data/criterion-cache/` are reused for 24 hours; add `--refresh` to fetch details again. The catalogue is freshly fetched each run. Four concurrent detail workers use timeouts, bounded retries/backoff and a short request delay.

The collector checks pagination loops, duplicate IDs, changing totals, count discrepancies and detail identity. ID-only provider URLs redirect to canonical slugs; multipart works use Criterion's series routes. Public JSON-LD supplies synopsis, original year, directors, cast, exact duration, genres, production countries, languages and artwork. Raw metadata stays in JSON exports. A catalogue entry whose detail page returns HTTP 404 retains only catalogue metadata, has `catalogue_only` detail status, and links to official provider search rather than a broken film page. Completeness means every catalogue entry is represented; `detailCount` and `catalogueOnlyCount` separately report enrichment coverage. Other errors prevent publishing a complete export. Subtitles and regional offers remain unknown unless directly established; spoken language is not treated as subtitle evidence. Data is from the default catalogue observed on the local network, not a verified US/Canada availability inventory.

The website's public endpoints can change and are not a supported developer API. The collector does not log in, download films or access paid content. Shared film identities across providers are not automatically merged. Large catalogues render in batches of 48 with a Show more button; search and filters still cover every imported film.

## Klassiki snapshot

MUBI US collection is supported with `node cli.js collect mubi`, `node cli.js validate mubi`, and `node cli.js import mubi`. See [the MUBI workflow](providers/mubi/README.md) for trials, source-region checks, upcoming films and availability evidence. Other MUBI countries are not collected yet.

Kino is supported through a verified browser catalogue snapshot followed by public detail enrichment. See [the Kino workflow](providers/kino/README.md) for discovery/export, trial and full import commands. Browser discovery is required when refreshing its catalogue; the CLI does not bypass marketing-site access restrictions.

Source: https://klassiki.online/library/. Initial export: 186 titles with descriptions/poster URLs; 180 with structured year/director/country. Six entries link to shared short-film collections. Description preserves the public overview and credits. Blanks mean no confidently parsed value. Runtime comes only from explicit description text, never bonus video durations. Country means production origin, not streaming territory.

Public catalogue membership does not guarantee current playability. Regional availability remains unverified, so Klassiki currently creates no availability rows. Generic site notices are not title-specific evidence. Legacy VHX watch links are preserved; enrichment uses the current public films hostname. No videos or subscriber-only content are collected. Enrichment failures are recorded in data/enrichment_errors.json.

Genre and director labels are normalized for browsing in `public/catalogue.js`, while raw SQLite/provider metadata is preserved. Genre aliases combine case, spelling and Portuguese equivalents (for example Erotic/Erotica/Erótico and Sci-Fi/sci_fi/Ficção Científica); distinct subgenres remain separate. Format-only feature labels and the invalid genre `three` are omitted. Director suggestions list individuals from explicit joint credits and group accent, spacing and punctuation variants; source-specific aliases for shared-surname joint credits are explicit. Similar spellings, initials versus full names, transliterations and reversed names are not guessed. The same director index drives display, suggestions and filtering. Existing genre URL aliases are normalized on load. Extend these shared rules for future providers rather than changing source metadata.

Actor search uses the stored cast credits, with a dedicated Actor field, up to eight matching name suggestions, keyboard selection and URL persistence (`actor=`). It combines with every catalogue filter and To Watch. Actor labels use the same conservative typography grouping as directors; cast credits with missing actors cannot match an actor query. The generic people autocomplete is shared by actor and director inputs.

Every title card has a visible View full details affordance. Opening details adds `movie=<id>` to the current URL; opening or bookmarking that local URL restores the details card after loading. Closing the dialog (including Escape) removes only the movie parameter, retaining catalogue filters. Details include available credits, synopsis, type/year/country/runtime/seasons, languages/subtitles, provider access links, catalogue-check dates and To Watch controls. Missing director/cast/runtime values are labelled Not listed.

OMDb extended plots: see [setup, trial and source attribution](enrichment/OMDB.md). Existing provider descriptions remain intact; verified longer plots appear in an expandable spoiler section and participate in I-search.

To try **Explain these picks**, set `OPENAI_API_KEY` in the Frame server process environment and restart Frame. Run a story search in I-search, then select **Explain these picks**. This sends the query and catalog metadata for up to five of the highest-ranked matches to OpenAI's GPT-6 Luna. The request excludes account information and watch links. Frame displays the explanations beside the search controls and keeps its own ranking and availability. The button is hidden when the key is unset.

**Identify this film** uses the same key. Open **Find a film by description**, enter a remembered scene, and select any actor, director, year, country, spoken language, genre, or type filters you remember. Set **Max AI results** from 1 to 20 (default 20), then press **Enter**. GPT-6.1 Terra proposes likely titles from the hint and those film filters. Frame checks the suggestions against the local catalogue and shows verified matches first. When there is no exact-year entry, Frame accepts a one-year difference if the title, director, and type identify a single work, and displays the catalogue year. If the suggestions miss, select **Search my catalog** to retrieve catalogue candidates and check plot evidence in one step. The same action can search quoted dialogue in indexed subtitles.

**Preview AI request** opens a separate browser window showing the hint, film filters, and full identification request body. Previewing stays on Frame and makes no OpenAI call.

With the same key, **Verify plot matches** sends the story query and short catalogue plot passages to GPT-6.1 Terra. It checks up to 80 ranked results and up to 40 additional candidates whose synopsis contains nearby clue words. Films from the additional pool appear only if Terra supplies supporting text found in their plot. Frame takes you to **Plot matches** after the check, with full-premise matches before partial matches. Other original results remain under **More results**. When the check finds no supporting passage, the original result list stays in place.

If a model batch returns invalid JSON, Frame retries that batch once. If some batches still fail, Frame shows the verified matches it received and reports how many candidates it could not check.

I-search searches the meaning of saved plots and metadata locally, without consuming OMDb requests. Build or update its separate index with `npm run index:isearch`. See [intelligent search setup and limitations](isearch/README.md).

### Style discovery

The dedicated Style section offers curated movements, director checkboxes, full-catalogue title counts and source links. Multiple directors match with OR; other catalogue filters combine with AND. Selection is preserved in the URL, including an explicitly empty selection, and also restricts I-search candidates. These are director-based discovery lists, not film-level style classifications. French New Wave includes 25 directors grouped by their relationship to the movement; Italian Neorealism and Japanese New Wave are initial additional selections. Edit `public/styles.js` to extend the lists.

Mosfilm is supported by checking the full official catalogue for published full-film players. See [provider notes](providers/mosfilm/README.md) for export, import and metadata limitations.

OVID is supported through its full official All Films search, with dated master-list metadata, sitemap link recovery and episode grouping. See [OVID provider notes](providers/ovid/README.md).
## BritBox US

Collect with `node cli.js collect britbox`, validate with `node cli.js validate britbox`, then import with `node cli.js import britbox`. See [provider notes](providers/britbox/README.md) for US sitemap scope and playback limitations.


Exclude documentaries hides titles with a Documentary or documentary-subgenre label, including mixed genres, in browsing and I-search. The checkbox is saved as excludeDocumentaries=1 in the URL. Titles without genre information remain visible.
Prime Video US is supported through TMDB/JustWatch, including subscription, rent, buy and separately labelled Amazon Channels. Use the Access selector to filter access types in browsing and I-search. See [Prime Video provider notes](providers/prime_video/README.md) for collection commands, dated-discovery scope, incremental imports and progress files.

Actor search performance: browsing and I-search eligibility use a reverse actor-to-movie index rather than splitting every movie cast for each keystroke. Autocomplete uses pre-normalized names from the same index. The ignored `data/actor-search.json` cache is reused across restarts and validated against a SHA-256 signature of movie IDs and exact cast metadata. It is rebuilt automatically when cast credits change; to prebuild after a large import, run `node core/build-actors.js` from `movie_db`. Missing or unwritable cache files fall back to rebuilding in memory.

Series credit scope: Prime TV imports store TMDb aggregate episode credits as `director_scope=series_episodes`. Credits remain searchable by director but cannot classify the series as a cinema style. Details collapse and label episode directors, whole-series season totals and cast. Prime series availability does not verify offered episodes or seasons. New German Cinema discovery is limited to associated filmmakers’ works dated 1962–1982, a shortlist rather than a reviewed per-title canon. Tatort remains separate from the existing MHz Tatort: Falke record. The ignored `data/series-credit-audit.json` flags series with at least 20 credited directors for review; high counts do not themselves establish incorrect metadata.

I-search conservatively corrects clear English spelling mistakes before retrieval and displays “Searching as” when it changes words. Quoted dialogue and recognized names are preserved; explicit Russian-film requests also consider Soviet production.

HBO Max US subscription films and series can be refreshed with `node cli.js collect hbo_max`; see [the provider guide](providers/hbo_max/README.md) for scope, backups and review records.

Navigation keeps a tab-local view history for movie, similar-film, actor, director and category drill-downs. Back, Escape and browser Back restore the previous filters, loaded cards, I-search results, dialog contents and scroll positions. Completed searches are restored without rerunning them; abandoned requests cannot replace restored results. Very old or reloaded entries fall back to their URL.

My recommendations is a separate private per-account saved list. Use + Recommend on a card or in movie details, and open My recommendations in the header or List filter. Saves are unique per film across provider duplicates and independent of To Watch. Browse, I-search, similar-film eligibility and category bulk additions use the selected private list. No public sharing or other-user list lookup is exposed.

## Playback history

The owner can open Admin → Playback history to review Frame browser playback by account, film, start/end time, last position, and approximate elapsed viewing time. Records are stored privately in playback-grants.sqlite and retained for 90 days. Player preparation is recorded as “Player opened”; viewing begins only after a playing signal. The player reports state and position every 15 seconds and on playback events. Paused time is excluded; missing heartbeats are capped at 30 seconds per interval, so viewing time is an estimate, not a completion guarantee. Seeking does not add the skipped duration. Playing indicators require a signal within 45 seconds. A player-server restart marks unfinished records as interrupted. Existing viewers must reload their player to begin reporting. History starts with this update; direct VLC/SMB and Infuse sessions are outside this log. The history endpoint requires the library owner; viewers cannot query other people's records.
