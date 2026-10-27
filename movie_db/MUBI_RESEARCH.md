# MUBI investigation and integration

Completed October 27, 2026.

- Official help confirms regional catalogue/audio/subtitle differences: https://help.mubi.com/article/27-in-how-many-countries-can-i-watch-films-on-mubi and https://help.mubi.com/article/29-can-i-use-the-same-subscription-when-i-travel-to-other-countries.
- The general Film Database is not a streaming inventory. Used the public Browse streaming catalogue instead.
- Public HTML includes `__NEXT_DATA__` with a served-country context and structured film/consumable metadata. Canonical `/en/browse` works with Node; `/en/us/browse` behaved inconsistently across clients. Every collected page is checked for the observed US context.
- Alphabetical pagination reconciled 558 unique source IDs across 24 pages. Excluded nine series/episode representations, imported 549 standalone films.
- 538 films have live US subscription-catalogue evidence and valid source viewing windows. Eleven are upcoming and receive no live offer. No country/header assumption is substituted for the actual page context.
- Coverage: all 549 have descriptions, artwork, years, directors, production countries and genres. 540 have audio tracks, subtitle lists and exact playback durations. Cast is not provided by this page-data source.
- Trial: twelve films spread across the catalogue were checked against their public detail pages and passed validation.
- Import: 549 new records; repeated import inserted zero records. Database integrity and foreign keys pass. Total provider-specific records: 4,330 across four providers. Cross-provider duplicates remain separate pending reviewed matching.
- Tests: 24 pass, including live-offer identity/window/type checks, region rejection, metadata normalization, pagination and incomplete-export rejection.
- Availability is a snapshot, shown with its check date. No playback/DRM streams or private authenticated data were accessed. Other countries remain untested.
- Commands, behavior and source limitations: `providers/mubi/README.md`. A pre-import database backup remains under ignored `data/`.
