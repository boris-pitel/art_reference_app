# Continue this project

Last saved: October 27, 2026 (America/New_York).

## Start the app

Double-click `start-app.cmd`, or run:

```powershell
cd C:\Development\art_reference_app\movie_db
npm start
```

Open http://127.0.0.1:4318/. Keep the terminal open; Ctrl+C stops the server. Files and database persist after the server stops or the computer restarts. This is a local app, not a hosted site or an automatically starting Windows service.

## Current state

- Buildless browser app with poster cards, title/director search, provider/production-country/year filters, sorting, movie details and external provider links.
- Search now covers all stored movie/provider/availability fields, ignoring case and accents. Ordering includes release year and catalogue check date, each in both directions. Check date is not the first-added date.
- Shared validation and transactional SQLite importer, plus independent Klassiki and Criterion collectors.
- Database: `data/movies.sqlite`, schema version 2.
- Imported 186 Klassiki, 3,041 Criterion, 554 Kino, 549 MUBI, 232 BFI Player Classics, 2,629 DAFilms Americas, 920 35mm.online and 433 IZZY entries (8,544 provider-specific movie records). Cross-provider identities and same-title provider IDs are intentionally not automatically merged.
- Criterion: 3,031 detail pages parsed; 10 HTTP-404 detail pages retained as clearly labelled catalogue-only entries with official search links.
- Unknown regions/subtitles are not inferred. MUBI records 538 observed live US subscription offers; eleven upcoming films receive no current offer. Other providers' regions remain unverified. Nine MUBI series/episode entries were excluded from the movie import.
- Fifty-five tests passed. Repeat imports added zero duplicates; integrity and foreign-key checks passed.
- Shared enrichment uses Wikidata independently of streaming-provider collectors. BFI production countries are filled for 131 of 232 entries; 101 unresolved matches remain unchanged. Provenance is stored in `metadata_enrichment`, with JSON/CSV review reports in `data/bfi_classics_enrichment_wikidata.*`. A pre-enrichment SQLite backup is saved beside the database. Reapplying the same plan made zero changes.
- Run `node cli.js enrich PROVIDER --fields country` to preview, then add `--apply` to write verified missing values. See `enrichment/README.md` for adding fields and sources. Existing provider fields and availability offers are preserved. Node.js 22.16+ is required for SQLite backups.
- Official BFI release Credits are now an additional shared source (`--source bfi_releases`), also checked automatically by the BFI exporter. This resolved Silent Sherlock and Pressure, bringing database country coverage to 133/232 (99 remain unknown). The regenerated provider exports include four verified BFI-release country values; the separate Wikidata enrichment remains in SQLite/reports. Release-date and original production-date differences are retained as evidence, without changing movie years.
- General BFI film records are another reusable source (`--source bfi_films`), reading structured production countries from verified `/film/UUID/slug` pages discovered via the public CMS film index. This resolved 35 more countries, bringing current database coverage to 168/232. Of the remaining 64, 59 yielded no candidate through the current discovery method and five had candidates that failed verification; this does not prove the films are absent from BFI. See `data/bfi_classics_enrichment_bfi_films.json` and `.csv`. Existing fields and movie years remain unchanged.
- For fresh BFI exports, add `--enrich-film-records` to `collect bfi_classics` to opt into the additional per-film requests. Database enrichment is still separate from provider snapshot export; source records and match evidence are retained in both paths. See `enrichment/README.md`.
- All 64 remaining country gaps were audited individually without changing movie data. See `BFI_UNRESOLVED_AUDIT.md` and `data/bfi_classics_unresolved_audit.{json,csv,md}` for exact source checks, missing claims, rejected dates/directors, query limits, TV-volume issues and next actions. The audit found additional verifiable candidates for Bully, The Three Musketeers, Terminus, The Weight of Water and The Little Thief; they are findings for review, not yet applied enrichments. Other concrete issues include corrupted JosÃ© Padilha, Derek Jarmian versus Derek Jarman, and missing Caravaggio identity fields. Run `node enrichment/audit-unresolved.js bfi_classics` from movie_db to reproduce using caches/network. All 37 existing tests passed after adding diagnostic helpers.
- The subsequent approved fixes are applied: five audited country matches plus Elite Squad and The Angelic Conversation after director repairs. **Current country coverage is 175/232; 57 remain unresolved.** Four display fields were repaired (two titles with repeated spaces, José Padilha encoding, and the reviewed Derek Jarman spelling). `core/metadata.js` handles reversible text cleanup, and `core/reviewed-corrections.json` guards the specific spelling correction by provider/listing/title/year/old value so later imports retain the fix. Regenerated BFI JSON/CSV include corrected text and correction evidence.
- Missing production countries are now stored/displayed as lowercase `unknown` (105 total: BFI 57, Criterion 42, Klassiki 6). Country dropdown includes `unknown`; enrichment and audit still treat it as missing. Future imports store unknown for new missing-country entries and preserve known countries when source country is unknown. To count verified coverage, exclude `unknown` rather than using `COUNT(country)`.
- Separate director search filters only director names, supports case/accent-insensitive partial matches, combines with general search/provider/country/year, and is saved as `director` in the URL. Clear filters resets it. Browser verification: BFI + unknown yields 57 entries; adding John yields six; Clear filters restores all 4,562 entries.
- Wikidata enrichment now tries the film-focused search for unresolved primary results, keeping exact normalized title/year/all-director and unique-match checks. Source evidence and query are saved. Repair audit records are in `metadata_corrections`; `data/bfi_classics_metadata_repairs.json` and the latest Wikidata enrichment report include backups. Repeat application made zero changes; all 41 tests passed and integrity/foreign-key checks passed. The earlier 64-entry audit is a historical snapshot; seven of its entries are now resolved. The original Wikidata report was retained as `data/bfi_classics_enrichment_wikidata.before-reviewed-fixes.json`.
- MUBI refresh uses public Browse page metadata with observed-country verification (US only). See `providers/mubi/README.md`. Trial/full collection, validation and import are CLI commands.
- Kino discovery uses a browser DOM snapshot of all ten official All Films pages. Detail enrichment and import are CLI commands; see `providers/kino/README.md`. Refresh discovery in the browser before collecting again (snapshot freshness limit: 24 hours).
- Code belongs to the existing art_reference_app Git repository, under `movie_db/` only. Other app changes are unrelated.
- Generated data is saved locally under ignored `data/`; it is not included in Git. A pre-Criterion SQLite backup also exists there. No remote/cloud backup or push has been performed.

## Useful references

- `README.md`: usage, data contract, collection/import commands and limitations.
- `PROVIDER_CANDIDATES.md`: saved shortlist (Criterion, MUBI, Kino Film Collection, BFI Player, DAFilms, 35mm.online).
- `CRITERION_RESEARCH.md`: verified source behavior, coverage and follow-up research.
- `data/criterion_import_report.json`: current metadata coverage and missing-page list.

## Next decisions

Filmin Portugal was investigated at the user's request after IZZY. Browser advertises 2,026 films and 408 shorts; these counts are not yet reconciled inventories. Browser continuation exposed 120 unique film links; three detail samples passed shared validation, with country/director/year/runtime and sample audio/subtitles verified. Direct Node requests return 403, while ordinary browser metadata access works without login. Both discovery and detail extraction currently need a resumable browser snapshot workflow before CLI export/import. No adapter or SQLite records added. See `FILMIN_RESEARCH.md` and ignored `data/filmin-research/`. Next work is the scoped `filmin_pt` adapter/browser snapshot collector, full count reconciliation, export and import; keep playback offers unverified and the Portugal catalogue separate from Spain.

IZZY was selected from the new Israeli/Portuguese shortlist and is now exported/imported: 433 film-category entries after reconciling all 12 category pages, duplicates, eight single-film collections and one multipart work. Details have explicit years for 340 and directors for 342; all 433 countries remain `unknown` because the source does not supply them. Total unknown countries are now 554. No external country enrichment has yet been applied to IZZY. Repeat import added zero duplicates and integrity/foreign-key checks passed. See `IZZY_RESEARCH.md`, `providers/izzy/README.md` and `data/izzy_import_report.json`. New shortlist: `ISRAEL_PORTUGAL_CANDIDATES.md`; Filmin Portugal is next to investigate, with regional/subtitle limits to verify before implementing. No Portuguese provider has been imported. Continue one provider at a time.

35mm.online is implemented and imported: 921 source entries across all 21 pages reconcile to 920 standalone movies and one excluded series container (God’s Little Republic - series). Full validated JSON/CSV and manifest are in `data/35mm_*`. Seven countries are unknown; the database now has 121 unknown-country entries in total. First Haircut's blank title is resolved through matching official SEO metadata. Repeat import added zero duplicates, stored metadata matched the export, integrity/foreign-key checks passed, and the app API serves all 8,111 entries. All 51 tests passed. See `35MM_RESEARCH.md`, `providers/35mm/README.md` and `data/35mm_import_report.json`. No additional category/provider has been selected. Do not infer free worldwide playback or import unrelated audio/licensing/newsreel sections automatically.

DAFilms Americas is implemented and imported. All 132 pages reconciled to 2,629 unique IDs (131 pages of 20 and a final page of nine). Every detail page parsed successfully after supporting both title layouts. JSON/CSV exports and the page manifest are in `data/dafilms_*`; the reusable workflow is `providers/dafilms/README.md`. Production countries are known for 2,620 entries; nine are stored as `unknown`. The entire database now has 114 unknown-country entries. The catalogue includes masterclasses and other programmes, not solely feature films. No DAFilms country-specific playback offers were inferred. Repeat import inserted zero rows, every imported metadata value matched the export, integrity/foreign-key checks passed, and the running app API served all 7,191 entries. See `data/dafilms_import_report.json`. A pre-import SQLite backup is saved in `data/`. 35mm.online remains the next shortlist candidate; it has not been selected for implementation.

User deferred UK BFI Player; do not implement it for now. BFI Player Classics is imported separately: 232 unique videos across 34 public collections, including nested collections. See `providers/bfi_classics/README.md`. Geographic access and pricing remain unverified; no availability offers were inferred.

Continue one provider at a time. The user has not selected another provider yet. Options include reviewing source duplicates/missing details, researching title-specific regional availability, improving the browsing app, or choosing another provider from the saved shortlist. Ask the user which direction they want; do not start another full import automatically.

No refresh is needed just to use the existing app. Run `node --test` for tests. Use the README's collect/validate/import commands when intentionally updating provider data.
