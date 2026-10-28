# ARROW investigation

Checked and implemented October 28, 2026. User authorized full collection, export and import. Provider ID: `arrow`; 696 films/shorts imported. Initial findings and implementation results follow.

## Verified public sources

- https://www.arrowvideochannel.com/ — current destination of arrow-player.com; describes cult cinema/horror, themed collections, service in UK, US and Canada. Its trial wording is inconsistent (three and seven days); do not record prices/trial promises from this page without further verification.
- https://www.arrowvideochannel.com/stream-now — ordinary browser exposes movie rows and a Show more control without login. Static web reader returns mostly an empty shell. Do not use the homepage or `/browse` redirect as a full inventory.
- https://www.arrowvideochannel.com/collection — browser exposes both nested themed collections and movie rows; examples include Found Footage, Cult by the Century and Sci-fi Stunners. Collections are not automatically genres.
- https://www.arrowvideochannel.com/in-the-aftermath — browser verifies title, explicit `1988 • United States • Directed by Carl Colpaert`, synopsis, poster, and main movie runtime 1:12:02. Separate Extras contain three interviews/features with different runtimes. Main movie link: `/in-the-aftermath/videos/in-the-aftermath`.

Direct Node fetch of the sampled movie page returned HTTP 200, 126,779 characters, including the explicit director/production text. Thus a browser-discovery plus direct-detail collector looks feasible; one successful sample is not proof every page works.

## Required exporter behavior

1. Enumerate all public catalogue rows, follow Show more and collection pagination/nesting to completion, and retain a source manifest. Full inventory count is not verified yet.
2. Resolve film landing pages and direct `/videos/...` links, keeping films distinct from trailers, bonus features, collections, duplicate versions and episodes. Use verified stable identities; do not assume every collection is one film.
3. Parse explicit production year/country/director separately from synopsis. Convert observed runtime to exact seconds and display minutes using shared conventions. Verify more samples before implementing.
4. Check explicit genres, cast, audio and subtitle fields; these were not verified on the sample. Retain unknowns and original source evidence. Collection membership may support separate themes, not fabricated source genres.
5. Keep observed catalogue region distinct from production country. The service advertises US/UK/Canada, but title-specific territories and the observed regional catalogue have not been verified. Do not infer playback offers from metadata accessibility.
6. Validate complete inventory, export JSON/CSV, back up SQLite, import transactionally, repeat import, compare metadata and verify app results.

No login, subscription, trial signup or video playback was used. Only public metadata was inspected.

## Completed export and import

Browser discovery reconciled 24 named Stream Now rows plus its featured carousel (25 total), and ten Collections rows, against public server-rendered totals. Recursive traversal covered 682 collection/movie pages plus eight explicit series containers, 739 pagination responses in all. Public HTML caches and the complete source manifest are retained under ignored `data/arrow/` and `data/arrow_catalogue.json`.

Main-feature sections are separated from Extras. Stable video IDs deduplicate repeated appearances, including aliases with different collection-prefixed URLs. Explicit series containers and their videos are excluded; so are known extras that also appear in themed playlists unless independently placed in a main-feature section. Three themed collections render verified empty grids in the observed catalogue. They remain listed in the exclusion manifest; their descriptive claims are not treated as live inventories.

After structural filtering, 791 candidate videos reconcile to **696 films/shorts and 95 supplementary/episode exclusions**. Additional exclusions use explicit trailer/interview/commentary/introduction titles, numbered episode titles/URLs, or descriptions that identify featurettes, interviews, visual introductions and documentary instalments. Narrative films such as *Battles Without Honor and Humanity: Final Episode* are retained. There are no duplicate imported video IDs or exact titles. Different video versions with distinct IDs remain distinct; no title-only or cross-provider merging is performed.

All 696 records have director, exact runtime, description and poster; 592 supply production country/year and 687 cast. Remaining 104 countries are stored as `unknown`. This snapshot supplies no verified genre/audio/subtitle lists. Collection memberships remain raw provenance rather than fabricated genres. Unicode production separators and invisible leading characters are handled. Numeric detail identity is verified for 688; eight sparse pages instead require the source card ID plus matching visible video heading and canonical URL.

JSON/CSV exports are `data/arrow_movies.json` and `.csv`. SQLite backup: `data/movies.before-arrow-2026-10-28.sqlite`. First import inserted 696; repeat inserted zero. Scalar and array metadata, exact durations, integrity and foreign-key checks passed. Existing providers and 538 availability offers remain intact. The app API serves 11,674 total listings across ten providers, including all 696 ARROW entries. All 67 tests passed. See `data/arrow_import_report.json` and `providers/arrow/README.md`.

Complete means complete traversal of the public indexes in the observed catalogue, not all titles in every country. Title-specific playback regions remain unverified; no availability offers were inferred. Refresh discovery snapshots before the next intentional source refresh.
