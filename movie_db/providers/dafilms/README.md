# DAFilms Americas

Public catalogue and labelled film HTML are collected from the explicit Americas host. This adapter does not combine the global catalogue with Americas results.

```powershell
node cli.js collect dafilms
node cli.js validate dafilms
node cli.js import dafilms
```

`collect` follows every page from `/film?oa=1`, checking current/last pages, duplicate numeric film IDs, and completeness. It fetches canonical detail pages with four workers and spaced requests. Retry-After delays are respected. Raw HTML is cached locally for 24 hours in `data/dafilms-cache`; repeat the command to resume after an error. `--refresh` bypasses the cache. `--limit 8` still checks all catalogue pages but exports only eight evenly spaced detail samples; sample and incomplete exports cannot be imported.

Complete exports are `data/dafilms_movies.json` and `.csv`; the page inventory is `data/dafilms_catalogue.json`. Generated data is local and ignored by Git. Film IDs are stable numeric IDs, independent of URL slugs. Reimports update existing provider listings without creating duplicates.

Production year, countries, directors, runtime, synopsis and artwork come from labelled HTML; cast, audio and subtitles are retained where explicitly provided. Original title and additional credits remain in raw export evidence. Malformed Movie JSON-LD is not used, and its upload date is not treated as production year. Missing fields remain unknown.

The catalogue also includes masterclasses and other programmes. All main catalogue entries are retained; this inventory does not claim to contain only feature films. Detail titles support both the large banner heading and the alternate inline heading used by some titles.

Americas scope and visible access buttons do not prove a particular country's playback entitlement. No country-specific availability offers are inferred. The collector neither signs in nor plays or purchases films.
