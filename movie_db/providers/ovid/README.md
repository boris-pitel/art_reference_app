# OVID

Run from movie_db:

- node cli.js collect ovid
- node cli.js validate ovid
- node cli.js import ovid

Use --limit N for a separate, non-importable sample. --refresh bypasses caches. Full JSON and UTF-8 CSV exports are data/ovid_movies.json and data/ovid_movies.csv. Incomplete runs write ovid_incomplete.json and preserve cached pages for retry.

## Discovery and reconciliation

The primary source is OVID's official All Films search at https://search.ovid.tv/. The public search endpoint cart/advsearch/0/OFFSET/1 accepts the UI's POST sorting fields. Its reported start/end/total bounds are verified on every 10-item page; every source row receives a stable snapshot position. A repeated/missing page, changed total or duplicate position prevents import. The current public Movies index is much smaller than All Films, so it is used for link recovery rather than as the full catalogue.

Upcoming entries without a current film link are explicitly excluded. Broken search links are recovered from actual published URLs in https://www.ovid.tv/sitemap.xml or an exact live Movies title match. Recovery must agree with the search row's year and director when those facts are present. Same-title films are not merged just by name. Collection-context and standalone video URLs are accepted only when they identify the same video slug. All source counts reconcile through imported title records, explicit exclusions and documented aliases/grouped episodes.

Explicit Episode/Ep titles are grouped into series records. The series export retains every episode's identity, official URL and plot. Ordinary films with Part 1/Part 2 titles remain separate. Season count is only supplied when every grouped episode explicitly specifies its season. A series links to its first published episode; individual links are retained in rawSource. Explicit promotional and bonus-feature labels are excluded; independent films about cinema and film parts are retained. Reviewed obsolete-link corrections live in link-corrections.json and still require matching film metadata.

## Metadata

Full public video descriptions provide plots, director/cast credits, release year and runtime. Explicit genre fields and provider genre tags are normalized for display. Production country is only taken from a countries metadata field, not location/topic tags or viewing regions. Missing countries remain unknown.

The official master list at https://metafilm.ovid.tv/master-list-of-films-on-ovid/ is dated and count-checked. Exact title/year matches can fill missing credits, broad genre classifications and runtime. The source table row/date is retained in rawSource. Its US/CA viewing-region values are historical availability metadata, never production country and never newly verified offers. No title-specific subscription or regional access is asserted merely because a public page exists.

Four HTTP workers share request spacing of at least 250 ms. Requests have timeouts, bounded retries and Retry-After backoff. Detail caches last seven days, search pages one hour and the sitemap one day; --refresh forces network retrieval. No videos are downloaded and no OMDb requests are used. After importing, run npm run index:isearch to update the local semantic index.
