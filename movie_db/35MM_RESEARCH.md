# 35mm.online investigation

Implemented October 27, 2026. The production adapter checked all 921 catalogue entries and imported 920 standalone movies; one series container was explicitly excluded. See `providers/35mm/README.md` for repeatable collection/import commands. Initial research findings follow the completion report below.

## Completed export and import

- All 21 live catalogue pages reconciled: 359 feature-section entries, 361 documentaries and 201 animations. `God’s Little Republic - series` (CMS 182085) is a series container, not a standalone movie, and is listed in the export's exclusions. Its episodes were not expanded.
- Full validated JSON/CSV: `data/35mm_movies.json` and `.csv`; inventory: `data/35mm_catalogue.json`. Source totals reconcile as 920 records plus one exclusion, with zero unresolved errors.
- Detail coverage among 920 imported movies: production year 920; director 903; production country 913; runtime 917; synopsis 918; artwork 920; audio languages 475; subtitles 591; cast 403; genre/category labels 919. Seven missing countries are stored as `unknown`.
- First Haircut (CMS 8907) has blank English titles in both listing and detail content. Official SEO metadata supplies its title and matching canonical URL. The generic fallback retains this evidence; no title was inferred from its slug.
- A pre-import SQLite backup is saved in `data/`. First import inserted 920; repeat import inserted zero. Stored metadata matched the export, integrity was `ok`, and foreign-key checks returned no errors. Existing providers and all 538 MUBI offers were preserved; no regional offers were inferred for 35mm.
- The running app API serves 920 entries for provider `35mm`, bringing the overall catalogue to 8,111. All 51 tests passed. See `data/35mm_import_report.json` for verification and coverage.

## Verified inventory

The official `robots.txt` advertises `/Home/XmlSiteMap`, which links the English sitemap `/Home/XmlSiteMapLang?lang=en-us`. It contains repeated URLs and mixes VOD, audio, licensing, education and other pages. Do not import the entire sitemap as films.

| Initial scope | Unique entries | Live listing pages at 48 per page |
| --- | ---: | ---: |
| Feature films | 359 | 8 |
| Documentaries | 361 | 8 |
| Animation | 201 | 5 |
| Total | 921 | 21 |

Every page was fetched and checked for stable totals/page counts, matching page numbers and unique CMS IDs. All 921 CMS IDs and playback IDs are unique across the three categories. Their URL sets match the corresponding unique sitemap URLs exactly (zero differences). These are catalogue entries, not verified regional playback offers. Per-title asset validation is still required during full detail export.

Additional unique VOD leaf URLs in the sitemap: 3,473 chronicles/newsreels, 89 children's entries, 56 Teatroteka entries, 48 lost-art entries and ten music-library entries. These are discovery counts, not fully audited film inventories. Children's sections also have nested paths; series/episode relationships require separate handling. Audio, education, licensing, subscription/package purchase pages and unrelated pages should be excluded from the initial movie import.

## Public metadata and request format

The site is a JavaScript application. Its published bundle loads anonymous page data with:

```text
GET https://cms.35mm.online/umbraco/api/content
x-origin-url: https://35mm.online/en/vod/feature-films/pilot-pirx-s-inquest
x-language: en-us
```

Successful asset pages return HTTP 200 plus `statusCode: 200`, `culture`, and `content.alias: asset`. Content includes CMS identity (`favoriteModel.id`), playback identity (`atdId`), canonical relative URL, title, production country/year, duration in minutes, genre labels, cast/crew roles, synopsis, artwork, language/subtitle codes, accessibility flags, premiere date, and series/package flags. Preserve both IDs and validate identity/type/canonical URL before normalization. Do not mistake production-company credits for directors or cast.

Category content supplies `listView.loadItemsEndpoint` and filter definitions. Public listing requests use `/umbraco/api/search?page=N&limit=48`; **the `x-origin-url` header must include the category's filter query**, built from those definitions. Example feature filters: `parentID.4=3158,3158` and `__productionYear.4=1940,2026`. Do not hardcode filters permanently: discover them from the category content.

A probe supplying filters only in the API query returned zero results. A probe omitting category filters returned 15,003 mixed records (including audio playlists). The site's own request format returned the correct 359 features. Pagination and scope checks are essential.

## Detail trial

Six public detail pages were normalized and passed the shared validator. This is a non-importable research sample at `data/35mm-research/sample-metadata.json`, not a production export.

| Title | Production year | Country supplied | Runtime |
| --- | ---: | --- | ---: |
| Pilot Pirx's Inquest | 1978 | Poland | 95 min |
| The Case of Spy Pilecki | 1991 | Poland | 27 min |
| Libido | 1967 | Poland | 8 min |
| Polish Film Chronicle 60/12A | 1960 | Poland | 11 min |
| The Fracas In The Town Of Przechwalkowo | 1976 | Poland | 11 min |
| Above | 2014 | Poland | 74 min |

The newsreel has no explicit director in the sampled credits; this remains null. Empty genre strings occur and must be removed. Language codes vary (`PL`/`pol`, `EN`/`eng`); normalize documented equivalents and retain unknown codes/raw evidence. Missing audio must not be inferred from country. Detail duration is minutes, whereas listing-card duration is seconds: keep units explicit. Production year and premiere differ (Pirx: 1978 versus May 1979); use the explicit production year. Supplied countries may be incomplete: Pirx's structured country is Poland although its synopsis mentions co-production. Retain source evidence and avoid silently inventing additional countries.

## Access and territories

The [official terms](https://35mm.online/en/regulaminy-i-polityki/terms-of-service), retrieved through the public content endpoint, describe free, subscription and individual paid access. Account requirements apply to purchases and adult free material. Do not repeat older claims that the entire service is free.

Terms allow territorial restrictions for individual titles, including Poland-only access, and describe conditional portability for verified Polish residents temporarily in the EEA. They do not establish a per-title, per-country rights list. Sample metadata fields `avaliable`, `avaliableMovie` and `price` are null, which does not prove free or worldwide access. Some related cards show rental prices/subscription labels; these are not universal entitlements.

No login, payment or video playback was performed. Initial metadata import should use `offers: []`; production country remains separate from playback region. A public page being accessible locally does not verify the film can play locally.

## Implementation recommendation

Build one provider adapter using the shared validator/importer. Discover the three category filters, enumerate and reconcile all 21 current listing pages, deduplicate stable CMS IDs, then fetch each canonical asset page. Record explicit scope, source timestamps, raw metadata and exclusion reasons. Support cached retries, bounded concurrency/backoff, changing-total detection and non-importable trial/incomplete exports. Back up SQLite before a validated full import, repeat it to verify no duplicate inserts, and check integrity and app results. Keep additional programme categories outside this initial scope until reviewed.

Ignored local research evidence and reproducible probes are under `data/35mm-research/`, including `catalogue-reconciled.json`, the sitemap, category data, six raw detail responses and public terms. Production export coverage is recorded in the completion report above.
