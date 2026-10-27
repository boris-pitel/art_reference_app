# IZZY TV film catalogue

```powershell
node cli.js collect izzy
node cli.js validate izzy
node cli.js import izzy
```

The current site uses `/catalog`; its former `/browse` path returns 404. The collector discovers the public FEATURE FILMS, DOCUMENTARY FILMS and ISRAELI SHORT FILMS filter IDs, follows all pages, checks counts and scope, and merges repeated video IDs across categories. This is a film-category scope, not every programme on IZZY.

Collection wrappers are examined separately. A uniquely matching full-film child is used instead of interviews/extras. The unfiltered public search inventory supplies the child's canonical URL when available. Otherwise, a uniquely identified child retains its video ID and the public collection watch URL. A collection containing matching numbered parts is retained as one multipart work with unknown duration. Unresolved collections are listed separately for review rather than silently discarded. Supplementary programme/episode titles are recorded as explicit exclusions.

Both subscription and free-page HTML layouts are supported. Explicit production-year/credit labels are parsed from the description. The displayed Released date and catalogue publication timestamp are upload dates and are not used as production years. Countries and audio languages remain unknown unless explicitly supplied. Title-level subtitle lists and exact duration are kept when present. JSON retains the source description, parsed facts, displayed fields, category membership and collection-resolution evidence.

Generated exports are `data/izzy_movies.json` and `.csv`; page inventory is `data/izzy_catalogue.json`. Trial (`--limit 8`) and incomplete exports use separate files and cannot be imported. Four workers space requests and use bounded retries, timeouts and Retry-After delays. Detail HTML caches last 24 hours in `data/izzy-cache/`; rerun to resume, or add `--refresh` to bypass caches. Catalogue enumeration is fresh every run. All generated data is local and ignored by Git.

The general FAQ says IZZY is available outside Israel and describes English subtitle support, but this is not a verified country-by-country entitlement for each film. No country offers are inferred from membership labels, a local unblocked flag, or subtitle claims. The collector does not sign in, buy or play videos. Existing shared enrichment can later fill missing metadata through verified external matches.
