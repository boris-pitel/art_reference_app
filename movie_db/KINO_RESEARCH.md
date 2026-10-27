# Kino Film Collection investigation

Investigated October 27, 2026. Research only; no Kino collector or import has been performed.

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

## Next work

- Test normal browser access to the official All Films pages.
- Verify a complete catalogue count and dependable enumeration path.
- Check metadata coverage across several public film pages and main-film/runtime selection.
- Implement and test a small collector only after that access path is established.

Local inspection snapshots are under ignored `data/kino-research/`. No movie database rows were changed by this investigation.
