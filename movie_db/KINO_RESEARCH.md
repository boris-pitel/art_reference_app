# Kino Film Collection investigation

Investigated and implemented October 27, 2026. Initial research notes below are retained as context.

## Verified implementation result

- Normal browser access succeeded through the viewing site's SEARCH link. The official All Films pagination yielded 554 unique watch URLs across ten pages (nine pages of 60, final page of 14), with no further next-page link.
- All 554 public detail pages were collected and imported. One rate-limited request succeeded on a checkpointed retry. The collector now uses two workers with retry/backoff and a shared cooldown for HTTP 429.
- Coverage: 554 descriptions, years, directors, production countries, genre values, language/subtitle notes and artwork links; 550 exact main-film durations; 549 cast/featured-subject values; 345 explicit English subtitle/intertitle values. Other fields remain unknown rather than inferred.
- Second import inserted zero duplicates. Database now contains 3,781 provider-specific movie records: 186 Klassiki, 3,041 Criterion, 554 Kino. Integrity and foreign-key checks pass.
- Nineteen tests pass. Browser verification confirmed the Kino filter, all-fields search, and Gerhard Richter Painting details (97 min 39 sec).
- Refreshing Kino discovery requires a fresh browser DOM snapshot. Enrichment/import are reusable CLI commands; see providers/kino/README.md. No marketing-site challenge was bypassed or authenticated API credentials replayed.
- Regional availability remains unverified. Cross-provider movie matching is still separate work.
- Local exports: data/kino_catalogue.json, data/kino_movies.json, data/kino_movies.csv, data/kino_import_report.json. Pre-import database backup retained under data/.

## Findings

- Official FAQ: https://kinofilmcollection.com/faq. Service operates in the US and Canada; the FAQ explicitly warns that not all titles are available in Canada. Prime Video Channels is a separate subscription route; do not assume identical accounts/catalogues.
- Official All Films page: https://kinofilmcollection.com/search. Search-indexed official pages expose title, director, genre, year, production country, language/subtitle notes, artwork and watch links. Pagination was observed through page 10 on https://kinofilmcollection.com/search/?page=8. A total catalogue count has not been verified.
- Direct local requests to the marketing homepage and search page returned HTTP 403 with a Cloudflare JavaScript/cookie challenge. No bypass was attempted.
- Viewing catalogue: https://watch.kinofilmcollection.com/browse. Direct local request succeeded without login. Vimeo OTT/VHX underlies this site, similar to Klassiki's public film pages.
- Public embedded browse data reports 41 catalogue sections, initially showing 4, with pagination links. **41 is a section count, not a movie count.** Initial sections: Featured (13 items), Recently Added (12), Trending Films (10), Films You Might Like (30). Film overlap across sections is expected.
- An unauthenticated request to the published API pagination URL returned HTTP 401. It is not an open unauthenticated API; no credentials were extracted or replayed.
- https://watch.kinofilmcollection.com/recently-added successfully exposed public film links. This collection is not a complete inventory.
- Sample public detail page verified locally: https://watch.kinofilmcollection.com/gerhard-richter-painting. Its description lists director Corinna Belz, Documentary, 2012, Germany, German with English subtitles, a featured subject and a synopsis. Artwork is exposed in og:image. The main film video card shows runtime 1:37:39 and video ID 4125451. Distinguish that video ID from a collection ID, and main-film duration from trailers/extras.
- A marketing watch link for Mary Oliver redirected to Browse through the web-fetch service. Catalogue links can be stale, unavailable in the observed region, or otherwise redirect; verify final destination and identity during collection rather than accepting a generic Browse page as a film.

## Recommended approach

1. Establish reliable, permitted catalogue enumeration through the official All Films pages in a normal browser or a supported feed/API. Browser access has not yet been tested for these marketing pages. Do not describe featured/recently-added sections as the full catalogue.
2. Confirm pagination and reconcile all unique titles/provider identities, recording source timestamps and redirects. Deduplicate repeated sections by stable provider identity, not title alone.
3. Enrich from the public viewing pages, reusing the VHX-style description parsing patterns from Klassiki. Parse main-film IDs/durations explicitly. Preserve raw source data for ambiguous country/language strings.
4. Trial a varied small batch before a full import. Integrate with existing normalization, validation and import code; mark incomplete exports and unavailable detail pages accurately.
5. Treat production country separately from availability. Do not infer US/Canada offers from the service footprint; investigate title-level region evidence independently.
6. Preserve multiple provider listings per film. Automatic cross-provider title merging remains a separate, unresolved task.

## Follow-up work

- Investigate a supported feed or API for fully unattended catalogue discovery.
- Review the four unknown main-film durations and any source-identity changes.
- Establish title-level regional evidence separately from production country.

Local inspection snapshots are under ignored `data/kino-research/`.
