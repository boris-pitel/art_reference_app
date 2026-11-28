# Shared metadata enrichment

Enrichment reads imported movies from SQLite. It is independent of streaming collectors and works with any registered provider. The initial source is Wikidata, using its public search and entity APIs without credentials. The initial supported field is `country` (production country / country of origin), never streaming availability.

From the repository root, preview and then apply:

```
node movie_db/cli.js enrich bfi_classics --fields country
node movie_db/cli.js enrich bfi_classics --fields country --apply
node movie_db/cli.js enrich kino --fields country --apply
node movie_db/cli.js enrich bfi_classics --source bfi_releases --fields country --apply
node movie_db/cli.js enrich bfi_classics --source bfi_films --fields country --apply
```

`--source wikidata` is the default. `--limit 8` creates a sample report; `--db PATH` selects another database. Applying a nonempty plan first makes a timestamped SQLite backup beside the database. Existing values are preserved, including if they change while enrichment is running. Provider reimports that omit the field retain enriched values. An explicit later provider value takes precedence through the normal importer.

Automatic matches require an exact normalized title/alias, an exact stated release year with year precision, and every listed director matching a Wikidata director label or alias. Multiple matches, incomplete identity data, spelling differences and missing source properties stay unchanged. Country of citizenship, filming location and the viewer's country are never used. Matching and coverage are deliberately conservative; unresolved titles are listed for review.

Provenance is stored in the optional `metadata_enrichment` table: movie, field, source entity/URL, value, match evidence and timestamp. This table records enrichment writes; if a provider later supplies a different value, that old record remains historical evidence, not provenance for the replacement. Detailed reports are saved to `data/PROVIDER_enrichment_wikidata.json`; API responses are cached for 30 days in ignored `data/enrichment-cache/wikidata`. Remove the relevant cache files to request fresh source data. Original provider exports remain source snapshots; enrichment is applied to the database and recorded separately in the reports.

Requests use the project repository URL in the User-Agent, are throttled, and respect server Retry-After cooldowns. Set `MOVIE_DB_USER_AGENT` to your own identifying application/contact string when reusing the script elsewhere.

Each run also writes a CSV beside the JSON report, with titles, proposed country values, match status, reason and source links. Check the JSON report's `applied` flag to distinguish a preview from applied changes.

## Official BFI release metadata

The `bfi_releases` adapter enumerates the published BFI film-release programme through the same public CMS used by bfi.org.uk, following its pagination. Country comes only from the dedicated Credits section, with an explicit recognized country name/code and production dates. Venue locations and countries mentioned in synopsis prose are excluded. This source currently covers 60 release pages, not every film in the BFI streaming catalogue. It is not an import of the deferred UK BFI Player service and supplies no streaming availability offers.

Matches require the same normalized full title (allowing a trailing restoration label), all listed directors, and a compatible date. Production dates allow a one-year difference. A documented restoration can instead match the catalogue year to the release page's publication year; original production dates remain in the saved evidence. Neither path changes the stored movie year. Unknown country wording, multiple candidates and incomplete matches stay unresolved.

BFI Player Classics collection runs this source automatically before writing JSON/CSV. Extra metadata is recorded in `rawSource.enrichment.bfi_releases`. If the extra source fails, the streaming catalogue still exports and the envelope's `enrichment` status records the error. The standalone enrichment command can apply the same source to missing fields for any imported provider, saving database provenance and a backup. API responses are cached for 24 hours. The programme identifier is a source configuration constant in `bfi-releases.js` derived from the official page's public state.

## General BFI film records

The `bfi_films` adapter searches the public CMS film index (`/api/films`, linked from the public API resource index), follows bounded result pagination, and reads each candidate's `/film/UUID/slug` page. Only structured `componentState.film.productionCountries` supplies country values. The page's UUID and canonical film URL must agree with the discovered record. No synopsis, filming location, citizenship, or streaming region is used as a substitute.

Matches require a unique normalized full title (or an explicit title alias from that record's official BFI Player link), all listed directors, and a source year within one year of the provider year when available. A missing provider year can be accepted with a unique exact title/alias and all directors; the report explicitly records that the provider year was absent. Source year is retained as evidence, not written over the catalogue year. Ambiguous records, incompatible dates, missing countries, and source errors remain unchanged.

Title discovery initially uses the full provider title, with a pre-colon title fallback if no result is found. Other spelling/punctuation differences may still prevent discovery; this is conservative coverage, not a claim to search every BFI record perfectly. API responses and film HTML are cached for seven days. Country names are preserved as BFI supplies them, including constituent-country labels.

The same adapter works for any imported provider through `enrich PROVIDER --source bfi_films --fields country`. For a fresh BFI Player Classics export, opt into its additional per-film requests with `node movie_db/cli.js collect bfi_classics --enrich-film-records`. This runs after the standard release-page enrichment, preserving filled fields and saving general-record evidence under `rawSource.enrichment.bfi_films`. JSON/CSV exports and the SQLite enrichment reports remain separate outputs; collecting does not automatically import.

## Audit unresolved records

Run `node movie_db/enrichment/audit-unresolved.js bfi_classics` from the repository root after the Wikidata and BFI film enrichment reports exist. The audit reads current missing-country records without changing the database, reconstructs original Wikidata checks from cached entities, expands BFI title variants, and performs director-bearing full-text Wikidata searches. It saves per-entry faults, source candidates, year/director comparisons, search result counts/caps, and next actions to `data/bfi_classics_unresolved_audit.{json,csv,md}`. The readable snapshot `BFI_UNRESOLVED_AUDIT.md` records the October 27 review.

Audit categories identify the first actionable blocker and may overlap with additional faults on the same entry. Wikidata's diagnostic full-text search inspects up to 20 hits; BFI title variants are also bounded. Missing or rejected candidates do not establish that a film or its country is absent from the reference database. The audit does not silently substitute a series, remake, or differently credited film.

## Reviewed text repairs and improved discovery

Wikidata enrichment now uses that film-focused search as a fallback when the primary title search cannot verify a match. It accepts only a unique normalized full title/alias, exact release year, and every listed director. Country still requires explicit country-of-origin claims with resolved labels. This changes discovery, not the matching threshold. Conflicting years, incomplete identities and TV-volume/series substitutions remain unresolved.

Shared validation normalizes repeated display spaces and repairs Latin-1/UTF-8 mojibake only when decoding succeeds and round-trips exactly. Legitimate accented names are retained. Reviewed spelling corrections live in `core/reviewed-corrections.json` and require the specified provider, listing ID, title, year and original value. They apply to subsequent imports; BFI collection also saves normalized text and evidence in its JSON/CSV, avoiding reintroduction from cached source text.

Stored country `unknown` is a missing-value marker and remains eligible for enrichment and unresolved audits. It never overwrites a known country during provider import. New missing-country rows use this marker; raw provider exports may still use null when the source provides no value.

To preview repairs to an existing provider database, run `node movie_db/enrichment/repair-metadata.js bfi_classics`; add `--apply` to back up SQLite and apply them transactionally. The optional `metadata_corrections` table and `data/bfi_classics_metadata_repairs.json` retain before/after values, source links and reasons. Country enrichment remains a separate `enrich` command with its own backup and provenance.

To add another field, register its fixed database column and validator in `core.js`, and return that field from the source adapter's `values`. To add a source, implement the lookup adapter contract (row, match status, source identity/URL, values, evidence) and register its factory in `run.js`. No provider collector changes are required. Test matching, missing-value protection, transaction rollback and provenance before use.

Sources: https://www.wikidata.org/wiki/Help:Data_access and https://www.wikidata.org/w/api.php?action=help&modules=wbgetentities
# Genre and plot backfill

From `movie_db`, run `node enrichment/collect-backfill.js` to cache public Klassiki genre archives and retry missing provider descriptions. Then run `node enrichment/backfill.js` to preview, or append `--apply` to update SQLite after an automatic backup. No credentials are required. Cached source responses are reused; remove selected files under `data/backfill/pages` when a fresh retrieval is needed.

The reusable enrichment core supports `country`, `genres` (JSON arrays), and `description`. Existing country lookup adapters still supply country only. Backfill uses explicit IZZY documentary membership, reviewed ARROW genre collections including nested main features, Klassiki archive memberships matched by exact watch path, and reviewed source-linked descriptions. It also copies missing values between providers only when normalized title, year, director and content type match and all populated candidate values agree. It does not merge films across providers.

Existing populated fields are protected at write time. Every added field has source evidence in `metadata_enrichment`. Reports, source caches, unresolved titles and timestamped SQLite backups are under ignored `data/backfill` and `data`. They remain local, outside Git. `reviewed-metadata.json` contains source-linked paraphrases checked against provider ID, title and year; add future reviewed exceptions there rather than embedding them in a collector. Missing values remain unresolved when source pages are inaccessible, omit the field, or cannot be matched safely. Source reimports preserve missing optional fields but can replace enrichment when the provider supplies a populated value.

# TMDB subjects and thin plots

TMDB enrichment works across every provider. Run `npm run enrich:tmdb -- --plan` to inspect coverage, then configure credentials and apply a batch. See [TMDB instructions](TMDB.md) for identity matching, backups, caching, request limits and I-search indexing.
