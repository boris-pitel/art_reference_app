# MUBI: US catalogue

```powershell
node cli.js collect mubi --limit 12
node cli.js validate mubi --input data/mubi_sample.json
node cli.js collect mubi
node cli.js validate mubi
node cli.js import mubi
```

The collector reads public server-rendered Browse page data at `https://mubi.com/en/browse?sort=alphabetical&page=N`. It requires the page's observed `Client-Country` to be US on every response. Region-labelled URL paths alone are not evidence of regional access. No private API credentials, login, location spoofing or video access are used.

The initial snapshot reconciles 558 entries on 24 pages: 549 standalone films and nine series/episode representations. Series are retained in the export's exclusion report and not imported as movies. Eleven films in Browse are upcoming rather than live; they are retained with explicit upcoming status and no current availability offer. 538 films have observed live US subscription-catalogue offers.

Browse supplies film IDs, synopsis, year, directors, genres, production countries, artwork, viewing windows, audio/subtitle options and exact playback duration where provided. Film IDs identify records. A trial also compares selected public detail-page IDs and metadata; the full collection uses the same metadata embedded in Browse without redundantly fetching every film page. Cast is unavailable in this source and remains null.

Offers require matching film identity, `availability=live`, an offered type of `catalogue`, and a viewing window containing the snapshot time. Trailer URLs, upcoming status, general film-database presence and production country do not establish streaming availability. Availability is a dated source observation, not a playback guarantee. Other countries are untested. Raw source metadata preserves viewing windows for later work.

Pagination checks page order, next page, consistent totals, unique IDs and final count. Only complete exports can be imported. `--refresh` forces collection; otherwise a validated US catalogue snapshot may be reused for five minutes. Failed pagination stops before replacing the prior successful export. Trial exports are distinct and cannot be imported.

Files: `data/mubi_catalogue.json`, `data/mubi_sample.json`, `data/mubi_movies.json`, `data/mubi_movies.csv`, and `data/mubi_import_report.json`. Data is ignored by Git. The website's page-data structure is an implementation detail and may change.
