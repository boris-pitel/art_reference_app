# Filmin Portugal investigation

Checked October 27, 2026. Public browser catalogue and detailed film metadata are accessible without login. Direct HTTP collection is blocked in this environment. No production adapter or SQLite import has been added; three manually verified research samples passed the shared validator.

## Catalogue scope and counts

The browser's public catalogue at `https://www.filmin.pt/catalogo` advertises 2,546 mixed results. Its content-type menu separates Filmes, Séries and Curtas:

- `https://www.filmin.pt/catalogo/filmes`: advertises **2,026 films**.
- `https://www.filmin.pt/catalogo/curtas`: advertises **408 shorts**.
- Film detail URLs use `/filme/SLUG`; short detail URLs use `/curta/SLUG`; series use `/serie/SLUG`.

These are displayed source counts, **not reconciled unique-ID inventories**. The two movie scopes total 2,434 advertised memberships before duplicate/identity checks. Full enumeration has not been performed. Portugal's catalogue includes international cinema; it is not limited to Portuguese productions.

The catalogue uses scrolling to load more cards. A continuation check produced 120 distinct film URLs from 240 anchor elements: each card exposes separate image and title links. Discovery must deduplicate canonical URLs, verify selected type, record source total, detect stagnation and continue until its full unique inventory reconciles. Existing samples in `data/filmin-research/film-links-sample.json` are explicitly incomplete. Current ordering was Editorial; a stable supported sort should be selected and recorded for full enumeration.

Subscription and rental filters are visible on the film catalogue. Their full counts/overlap and title-specific commercial offers have not yet been audited. Series, episodes, trailers, extras and unrelated pages should be excluded from initial movie discovery. Do not merge the Portugal catalogue with Filmin Spain.

## Access method and exporter feasibility

Anonymous Node fetches to the homepage, catalogue, robots and sitemap returned HTTP 403 with an access-blocked page. No complete sitemap or direct API was established. The same catalogue and film pages load in the normal browser without login, payment or a challenge. Treat direct collection as unavailable unless a later ordinary request succeeds; do not build an importer around blocked HTML or assume an undocumented API is accessible.

Browser DOM extraction is feasible: public card anchors expose complete URLs and titles; visible detail headings and definition lists expose labelled metadata. Both catalogue discovery **and detail extraction currently need the browser**, unlike providers whose detail endpoints work from the CLI. Use cached browser snapshots as inputs to shared normalization/validation/import. This has not yet been implemented as a production collector.

No stable public numeric movie identity was verified during research. Trial records use typed canonical paths (`filme/paraiso`, `curta/com-amor-medo`) as provisional IDs. Implementation must establish stable source identity if available or document URL-slug identity and handle canonical changes conservatively. Do not infer identity from title/year alone or silently merge distinct versions/restorations.

## Metadata evidence

Visible film pages supply title, production year, runtime in hours/minutes, synopsis, directors, cast, genres, production countries, audio versions and subtitle languages where available. Countries appear under País/Países, separately from thematic tags. Parse Realização and Elenco separately. Preserve co-production countries. Country/genre/language labels are in Portuguese and require explicit normalization with original labels retained as evidence.

| Sample | Production year | Country supplied | Director | Runtime | Observed audio/subtitles |
| --- | ---: | --- | --- | ---: | --- |
| [Paraíso](https://www.filmin.pt/filme/paraiso) | 2025 | Portugal | Daniel Mota | 82 min | Portuguese original audio; English subtitles |
| [Franz](https://www.filmin.pt/filme/franz) | 2025 | Alemanha, Polónia, Chéquia | Agnieszka Holland | 127 min | Czech original audio; Portuguese subtitles |
| [Com Amor, Medo](https://www.filmin.pt/curta/com-amor-medo) | 2024 | Portugal | Casota Collective | 23 min | No explicit audio/subtitle list observed in the checked detail section; kept unknown |

The three normalized samples passed `core/validate.js`; see ignored `data/filmin-research/sample-metadata.json` (`complete: false`). Franz's countries are normalized to Germany / Poland / Czechia with the original labels retained. Cast was retained where explicitly extracted. Exact duration seconds are not invented from displayed minute counts. Generic VO/VOSP/VOSI badges are not expanded into unverified per-title language lists.

The browser snapshot includes detailed metadata beyond the abbreviated page text returned by web search. Full collection should extract the rendered labelled fields, not rely only on search results or the first visible cards. Public snapshots/probes are retained in ignored `data/filmin-research/`.

## Regions and subscriptions

[Official Portugal support](https://ayuda.filmin.es/pt-PT/support/solutions/articles/47001259202-ver-filmin-fora-de-portugal) says subscriptions acquired in Portugal may be used temporarily within the EU. Purchases cannot be made outside Portugal; rental tickets cannot be activated abroad. Some titles, particularly festival titles, can remain restricted to Portugal. This is not worldwide access or a verified local viewing offer.

The [general FAQ](https://www.filmin.pt/sobre-nos) describes original-version films and Portuguese subtitles for non-Portuguese content. Individual pages can offer English subtitles, as Paraíso demonstrates; do not assume them across the catalogue. Some older FAQ technical requirements are stale, so use current title pages and the newer support article for precise access claims.

No subscription, signup, rental, video/trailer playback, country switching or VPN was used. Access to metadata outside Portugal does not prove playback access. Initial catalogue imports should keep `offers: []` unless explicit country/title/access observations are separately established.

## Concrete next implementation

1. Build a browser snapshot workflow for both Filmes and Curtas with recorded filters, counts, canonical URLs, deduplication and full infinite-scroll reconciliation. Keep samples separate and non-importable.
2. Extract each rendered detail page through the browser with identity checks, bounded work, resumable snapshots and explicit error reporting. Verify country, director, cast, runtime and language fields against the three trial cases.
3. Add a `filmin_pt` adapter that normalizes Portuguese labels, preserves provenance and imports only complete validated snapshots. Confirm stable identity before publishing the full export.
4. Export JSON/CSV, back up SQLite, import transactionally, repeat the import to check duplicate prevention, then verify metadata and provider results in the app.

## Implemented import (October 27, 2026)

The complete browser inventory reconciles **2,026 films + 408 shorts = 2,434 unique canonical paths**. All were exported to JSON/CSV, validated and imported through the shared transactional adapter as `filmin_pt`. Series remain excluded. Canonical typed paths are listing IDs; slug changes require review.

Detail retrieval has limits: direct HTTP requests return 403 and larger browser batches frequently timed out. Retained evidence comprises 126 browser/basic snapshots and 676 public indexed official detail snapshots. The remaining 1,632 are explicitly `catalogue_only` with retrieval failure evidence, rather than silently omitted. Public indexed source age is retained; cast/audio/subtitles are only included when actually exposed. Complete export means catalogue coverage, not complete detail metadata.

All listings have explicit year, minute runtime, catalogue description and poster. Directors are present for 2,422, production countries for 801, genres for 799, cast for 74, audio languages for 69 and subtitles for 68. Missing countries (1,633) display as `unknown`. No playback offers inferred. Preserve all raw source evidence for later enrichment.

SQLite was backed up to `data/movies.before-filmin-2026-10-27.sqlite`. First import inserted 2,434; repeat inserted zero. Metadata comparisons, integrity and foreign-key checks passed; existing availability remained 538 offers. Database total is 10,978 listings across nine providers. All 60 tests passed. See `providers/filmin_pt/README.md` for the saved-snapshot collection contract and CLI workflow, and ignored `data/filmin_pt_import_report.json` for verification.
