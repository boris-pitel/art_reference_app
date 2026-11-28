# Hulu US

Run `node providers/hulu/refresh.js` or `node cli.js collect hulu` from movie_db. This scans and imports verified additions, with a database backup and review queue.

Scope: dated US subscription films and series attributed to Hulu (TMDb provider 15), via TMDb/JustWatch. This is not a direct or guaranteed exhaustive Hulu export. Hulu Live TV and premium add-ons are outside this scope. Missing listings receive fresh per-title availability checks; links open TMDb regional watch options.

Stable TMDb identities link existing Frame works. Ambiguous title matches await review. Existing movie metadata is preserved; missing IDs never trigger automatic deletion.

Status: data/hulu_refresh_status.json. Evidence and journal: data/hulu_refresh/. Snapshot: data/hulu_catalogue.json. The Mac trial is an independent copy and does not automatically receive these additions.
