# Shared metadata enrichment

Enrichment reads imported movies from SQLite. It is independent of streaming collectors and works with any registered provider. The initial source is Wikidata, using its public search and entity APIs without credentials. The initial supported field is `country` (production country / country of origin), never streaming availability.

From the repository root, preview and then apply:

```
node movie_db/cli.js enrich bfi_classics --fields country
node movie_db/cli.js enrich bfi_classics --fields country --apply
node movie_db/cli.js enrich kino --fields country --apply
```

`--source wikidata` is the default. `--limit 8` creates a sample report; `--db PATH` selects another database. Applying a nonempty plan first makes a timestamped SQLite backup beside the database. Existing values are preserved, including if they change while enrichment is running. Provider reimports that omit the field retain enriched values. An explicit later provider value takes precedence through the normal importer.

Automatic matches require an exact normalized title/alias, an exact stated release year with year precision, and every listed director matching a Wikidata director label or alias. Multiple matches, incomplete identity data, spelling differences and missing source properties stay unchanged. Country of citizenship, filming location and the viewer's country are never used. Matching and coverage are deliberately conservative; unresolved titles are listed for review.

Provenance is stored in the optional `metadata_enrichment` table: movie, field, source entity/URL, value, match evidence and timestamp. This table records enrichment writes; if a provider later supplies a different value, that old record remains historical evidence, not provenance for the replacement. Detailed reports are saved to `data/PROVIDER_enrichment_wikidata.json`; API responses are cached for 30 days in ignored `data/enrichment-cache/wikidata`. Remove the relevant cache files to request fresh source data. Original provider exports remain source snapshots; enrichment is applied to the database and recorded separately in the reports.

Requests use the project repository URL in the User-Agent, are throttled, and respect server Retry-After cooldowns. Set `MOVIE_DB_USER_AGENT` to your own identifying application/contact string when reusing the script elsewhere.

Each run also writes a CSV beside the JSON report, with titles, proposed country values, match status, reason and source links. Check the JSON report's `applied` flag to distinguish a preview from applied changes.

To add another field, register its fixed database column and validator in `core.js`, and return that field from the source adapter's `values`. To add a source, implement the lookup adapter contract (row, match status, source identity/URL, values, evidence) and register its factory in `run.js`. No provider collector changes are required. Test matching, missing-value protection, transaction rollback and provenance before use.

Sources: https://www.wikidata.org/wiki/Help:Data_access and https://www.wikidata.org/w/api.php?action=help&modules=wbgetentities
