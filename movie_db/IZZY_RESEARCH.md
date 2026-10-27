# IZZY TV export and import

Implemented October 27, 2026. The public catalogue is `https://streamisrael.tv/catalog`; the old `/browse` path returns 404. See `providers/izzy/README.md` for repeatable commands and scope rules.

## Verified inventory and collection handling

- Discovered the FEATURE FILMS (79 listings, two pages), DOCUMENTARY FILMS (269, seven pages) and ISRAELI SHORT FILMS (87, three pages) category IDs from the site's public filters.
- Checked all 12 pages, stable result totals, 40-card page sizes, scope-preserving next links, unique typed programme IDs and duplicates across categories. The 435 category memberships represent 433 distinct listings: 424 videos and nine collections.
- Enumerated the unfiltered public search inventory (702 programmes across 18 pages) solely to resolve full-film URLs inside collections. This mixed inventory was not imported wholesale; it includes episodes and supplementary programmes.
- Eight collection wrappers each resolve to a unique matching film child. Six children also have public search entries; two use their public collection watch URL while retaining the explicitly identified film video ID. Cinema Celebration - 50 Years of Israeli Cinema contains matching numbered parts and is retained as one multipart work with unknown runtime. Interviews and extras are not separate imports. All nine collections resolved; none remains pending review.
- Full export contains 433 records, zero detail errors, zero unresolved collections and zero supplementary-title exclusions. Numeric video IDs are stable identities; the multipart work uses its typed collection ID.

## Metadata coverage and limitations

| Field | Entries with a supplied/parsed value |
| --- | ---: |
| Title, description, artwork | 433 each |
| Production year | 340 |
| Director | 342 |
| Production country | 0 |
| Runtime | 432 |
| Explicit audio languages | 207 |
| Title-level displayed subtitles | 115 |
| Cast | 146 |

Countries are not explicitly supplied in the checked source descriptions/metadata and are stored as `unknown` for all 433 entries. No Israeli production country is inferred from the provider's focus. Shared enrichment can subsequently fill missing metadata using verified external matches. Credits, source descriptions and raw displayed fields remain in JSON evidence.

The rendered Released field and card publication timestamp refer to catalogue upload/publication. For My Daughter, My Love, the page displays June 2026 but explicitly credits Release Year 2023; the exported production year is 2023. Missing production years remain null. Both subscription and free-page description layouts are supported. Card duration or explicit detail duration supplies seconds, while multipart duration stays unknown. Artwork comes from the film card, never the subscription-plan advertisements.

The [current FAQ](https://streamisrael.tv/pages/faq) states worldwide availability excluding Israel and general English subtitle support, with additional languages varying by title. These are provider-level claims, not observed country-specific playback offers or per-title subtitle evidence. No country offers are inferred; title subtitle fields are filled only when the public detail page displays them. The local unblocked flag is retained as raw evidence but is not mapped to an unverified ISO country.

## Files and verification

- Exports: `data/izzy_movies.json` and `.csv`; page manifest and collection-resolution evidence: `data/izzy_catalogue.json`.
- Detail and discovery caches: ignored `data/izzy-cache/`; exploratory source snapshots and probes: `data/izzy-research/`.
- SQLite backup saved before import. First import inserted 433; repeat import inserted zero. Stored text/year/runtime metadata matched the export; integrity was `ok` and foreign-key checks returned no errors. Existing 538 MUBI offers were preserved; IZZY adds no availability offers.
- Verification report: `data/izzy_import_report.json`. The running app API serves all 433 IZZY entries and 8,544 provider-specific movie records overall. All 55 regression tests passed, including the final import-completeness guard.

Filmin Portugal is the next suggested provider investigation. No Portuguese provider has been implemented or imported yet; keep the one-provider-at-a-time workflow.
