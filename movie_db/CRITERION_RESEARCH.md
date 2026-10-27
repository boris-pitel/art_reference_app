# Criterion Channel integration research

Investigated and implemented October 27, 2026. Criterion is now collected and imported; the initial feasibility notes below are retained as research context.

## Implementation result

- Complete catalogue traversal reconciled 3,041 unique provider IDs.
- Imported all 3,041 listings alongside the existing 186 Klassiki listings (3,227 total provider-specific movie records). Reimport inserted zero additional records.
- 3,031 detail pages supplied structured metadata. Ten detail requests returned HTTP 404; those records retain only catalogue metadata, are explicitly marked `catalogue_only`, and link to official provider search. This is catalogue completeness, not a claim of complete detail coverage or current playability.
- Coverage: 3,029 descriptions, 3,031 artwork links, 3,038 years, 3,028 directors, 2,999 production-country values, 2,259 cast lists, 3,008 exact durations, and 3,031 genre/language lists.
- Some provider IDs share titles (including a missing-detail entry and a detailed entry). IDs remain distinct; title equality alone does not trigger a merge.
- SQLite migrated to schema 2. Integrity and foreign-key checks pass. Thirteen automated tests pass, covering pagination, source metadata, missing-detail fallback, migration, repeated imports and HTTP routes.
- Browser checks confirmed Criterion/Klassiki filtering, Barry Lyndon's detailed metadata, and the missing-page search fallback.
- Regional offers and subtitle availability remain unverified. No availability rows were inferred.
- Reproducible commands are in README.md. Local exports: `data/criterion_movies.json`, `data/criterion_movies.csv`; coverage report: `data/criterion_import_report.json`. A pre-import database backup is retained under `data/`.

## Verified findings

- The user's local network can fetch the public Channel homepage, All Films page and film detail pages without signing in. The web search service sometimes receives a geo-block page, so collection should run locally and detect region blocks explicitly.
- The official FAQ states the service is available in the US and Canada and that browsing does not require a subscription: https://www.criterion.com/faq/channel.
- Current public catalogue page: https://www.criterionchannel.com/all-films. The old criterion.com/channel/films address redirects here. Do not substitute the physical Criterion Collection catalogue for Channel availability.
- The All Films page loads its list through a public same-origin endpoint, observed in its published JavaScript: `/api/all-films/results?page_limit=60`.
- Response fields: `items`, `paging`, `total`. Each item includes `mediaid`, `title`, `release_date`, `duration` (seconds), and `contentType`.
- First response reported **3,041 films**, with 60 items and `paging.next_pagination_key="2"`. Page two, requested using `pagination_key=2`, also returned 60 items and next key `3`. Full pagination has not yet been traversed or completeness verified. At this size, expect about 51 pages.
- `/api/all-films/filters` returns `filterGroups` and `sortOptions`.
- Public film URLs use `/films/{mediaid}/{slug}`. Example verified: https://www.criterionchannel.com/films/aAUEybAm/barry-lyndon.
- The detail page contains parseable JSON-LD of types Movie and VideoObject. Verified metadata includes title, synopsis, artwork, original release date, duration, cast, genre, production countries, and spoken languages; director is in VideoObject. Do not confuse VideoObject uploadDate with the original film year.
- Sample: Barry Lyndon (1975), director Stanley Kubrick, duration PT3H5M18S, cast Ryan O'Neal / Marisa Berenson / Patrick Magee, genres Historical / Drama, production countries United States / United Kingdom. Spoken languages are not proof of subtitle availability.

## Recommended implementation

1. Add a `criterion` provider adapter using the existing shared normalization/import pipeline.
2. Traverse catalogue pagination until no next key remains; detect repeated keys/IDs, count discrepancies, HTTP failures and geo-block responses. Use conservative request concurrency, retries/backoff, and checkpoints for detail enrichment.
3. Obtain canonical film links from public provider data/pages rather than assuming slug construction always works. Stable identity should use `mediaid`.
4. Enrich from Movie and VideoObject JSON-LD, preserving raw source metadata. Extend shared storage for genres, separate spoken languages/subtitles, and exact duration seconds if needed (current schema only has integer minutes).
5. Validate the complete batch before importing. A failed/incomplete collection must not be described as complete or remove availability records.
6. Preserve catalogue provenance and collection time. Do not infer verified country offers from the FAQ's service footprint, a production country, or mere detail-page access. Canada has a separate linked hostname (`ca.criterionchannel.com`); its catalogue and per-title differences remain untested.
7. Keep Criterion and Klassiki movie identities separate until reliable external IDs or reviewed matches support linking them. The same film can appear on both providers.

The public endpoints are implementation details used by the website, not a documented supported developer API. Their shape can change; keep their logic isolated in the provider adapter.

## Follow-up research

- US/Canada title-level availability and subtitle evidence.
- Resolution of the ten unavailable detail pages and reviewed matching of duplicate titles/IDs.

Local inspection snapshots are in ignored `data/criterion-research/`.
