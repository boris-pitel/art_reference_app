# DAFilms investigation

Checked and implemented October 27, 2026. The reusable Americas adapter exported and imported all 2,629 unique catalogue entries from 132 pages. The notes below retain the initial research findings; final verification is recorded here and in `data/dafilms_import_report.json`.

## Completed export and import

- Explicit discovery scope: `https://americas.dafilms.com/film?oa=1`. All 132 pages were checked: 131 contained 20 entries and the final page contained nine; no repeated IDs were found.
- All 2,629 canonical detail pages parsed successfully. Thirteen use an alternate inline heading; both layouts are supported and tested. Catalogue entries include masterclasses and other programmes as well as films.
- Coverage: year 2,626; director 2,625; production country 2,620; runtime 2,628; synopsis 2,624; artwork 2,629; audio 2,255; subtitles 2,066; cast 252. No labelled genres were found. Missing countries are stored as `unknown` (nine entries); other missing fields remain null.
- Complete validated exports: `data/dafilms_movies.json` and `.csv`; inventory: `data/dafilms_catalogue.json`. Raw facts and source scope remain in JSON. Local HTML caches permit retries without downloading everything again.
- SQLite was backed up before import. First import inserted 2,629; repeat import inserted zero. Imported metadata matched the export, integrity was `ok`, and foreign-key checks returned no errors. Existing 538 MUBI offers were preserved; DAFilms has zero verified country-specific offers.
- The running app API returns the provider and all 2,629 entries; total catalogue size is 7,191. See `providers/dafilms/README.md` for repeatable collection, validation and import commands.

## Scope and catalogue discovery

- Official global site: https://dafilms.com/. A local request to its homepage redirected to https://americas.dafilms.com/, while https://dafilms.com/film stayed on the global host. The importer must select a scope explicitly rather than rely on that redirect.
- Recommended first scope: https://americas.dafilms.com/film. Its public catalogue exposes ordinary next-page links (`?page=N`) and stable numeric film IDs in `/film/ID-slug` URLs. Metadata can be collected without login.
- Initial sampling covered pages 1, 2, 3 and 132. Subsequent full traversal verified the complete 2,629-entry inventory, as recorded above.
- Global catalogue pagination advertises 54 pages. Naive extraction found 52 distinct film links on its first page, 50 on page two and 47 on the last page. Some links may belong to additional modules; do not infer a total or treat every page-wide film link as a main catalogue item. The Americas listing's structured ItemList is cleaner in the sampled pages.
- The first three Americas pages did not include two extra IDs seen on the global first page. This alone does not establish territory exclusions: different ordering or promotional modules could account for them.

## Metadata and parsing

The rendered detail HTML supplies labelled Direction, Year, Country, Duration/Runtime, and sometimes Audio Tracks and Subtitles. Details also include original title and, where provided, cast, screenplay, cinematography and other credits. Synopsis and artwork are public. Country and director lists should be parsed as separate list items rather than split on spaces; co-production countries and multiword names must be preserved.

Five unique film pages were exported and passed shared canonical validation:

| ID | Title | Year | Production countries | Minutes |
| --- | --- | --- | --- | --- |
| 19192 | Holler For Service | 2025 | Germany / United States | 77 |
| 19187 | Fall | 2022 | Russia | 99 |
| 19174 | living | 2026 | Austria / Germany / Morocco | 13 |
| 14551 | Our Child | 2021 | Switzerland | 82 |
| 8396 | Mural Murals | 1981 | France | 80 |

Sample source URLs use `https://americas.dafilms.com/film/` followed by `19192-holler-for-service`, `19187-fall`, `19174-living`, `14551-our-child`, and `8396-mural-murals`.

Important implementation findings:

- Some global catalogue JSON-LD blocks and all four initial detail-page Movie JSON-LD blocks failed strict JSON parsing. Visible HTML facts remain usable. Use guarded structured-data parsing with an HTML fallback; never silently assume a malformed block was accepted.
- Movie JSON-LD `dateCreated` describes the record's upload/publication date in the tested examples, not the film's release year. For example, Fall's page date is in 2026 while its explicit production year is 2022. Use the labelled Year field.
- Missing audio, subtitle, cast or country information must stay unknown. Neither production country nor synopsis language proves audio or subtitles.
- Durations are displayed in minutes. Do not invent exact duration seconds.
- Shared IDs across the global and Americas detail samples support a stable numeric provider identity; slugs can change. Store the explicit source host/scope in raw evidence.

## Access model and territory limitations

[Official FAQ](https://dafilms.com/faq): the platform supports subscription viewing, individual rental and downloads/purchases, with title-specific licensing restrictions. Not every film belongs to the subscription selection. Catalogue content can vary by territory and by the country of account registration. Language/subtitle information is intended to appear on film profiles and in Advanced Search.

Sample Americas pages displayed rental actions; Our Child also displayed a download option, while living displayed free viewing. Generic Subscribe banners appeared on multiple films, so they do not independently prove title-level subscription entitlement. Generic FAQ and subscription pages also use differing catalogue-size claims; these are not reconciled inventory totals.

The Americas hostname and USD pricing do **not** establish a two-letter playback country. No signed-in session, purchase, video playback, country switching or geo-restriction bypass was used. No explicit per-country rights list was established. The sample export therefore contains `offers: []` and raw scope `Americas`, with availability marked unverified. A catalogue-only initial import can accurately show movie metadata without asserting US or worldwide playback.

## Proposed implementation

1. Add a `dafilms` adapter with an explicit Americas scope and numeric film IDs.
2. Enumerate every main catalogue page with bounded retries, pagination-loop detection, duplicate-ID checks and a recorded page manifest. Confirm final-page handling and completeness before import.
3. Enrich detail pages using explicit labelled HTML fields, with source identity and redirect-host checks. Keep unrelated promotional links out of enumeration.
4. Save raw facts, scope, listing access labels and timestamps; validate before publishing full JSON/CSV. Keep trials separate and non-importable.
5. Back up SQLite, import transactionally through the shared pipeline, repeat the import to check idempotence, and verify the provider in the app. Regional offers require additional explicit title/country evidence.

The current research-only sample is `data/dafilms-research/sample-metadata.json` (`complete: false`, five records). Public page snapshots and reproducible probe scripts are saved beside it. They are ignored local research artifacts, not a reusable production collector or a complete catalogue export.
