# MHz Choice — Nordic Noir

Scope selected by the user: Nordic Noir, including films and series, clearly labelled. Source: `https://watch.mhzchoice.com/nordic-noir`. Provider key: `mhz_choice`. This is not the entire MHz Choice catalogue or every crime/mystery collection.

```powershell
node cli.js collect mhz_choice --limit 3
node cli.js collect mhz_choice
node cli.js validate mhz_choice
node cli.js import mhz_choice
```

Run from `movie_db`. `--refresh` bypasses the 24-hour public HTML cache. Trial/incomplete exports cannot be imported. Collection follows all linked public pagination, rejects repeated IDs, unknown content types, empty pages and identity mismatches, and saves `data/mhz_choice_catalogue.json`. Interrupted collection resumes from `data/mhz-choice-cache/`. Films must have a source movie classification; unclassified direct videos require review, preventing episodes from silently becoming films. A series is one record; seasons and episodes are not additional catalogue entries.

Detail pages supply a pipe-separated production header: genre, country, original language/subtitle information, rating and provider-supplied year. Preserve that header and its meaning in provenance: the displayed year is not independently verified as the series' original premiere. Country comes from the labelled header, not from locations in the synopsis. Genre includes the explicit provider Nordic Noir category. Season count is the number of unique available season-selector options, not a claim about worldwide production. Do not copy one episode's duration, director or cast onto its whole series. Missing series runtime/director/cast stays unknown.

Shared schema 3 adds `movies.content_type` (`film` or `series`) and `season_count`; legacy records default to film, and sparse reimports preserve existing types/counts. Normalized fields are `contentType` and `seasonCount`. Cards and details show Film/Series, and the Type dropdown combines with all existing filters and persists in the URL.

October 28, 2026 collection: **11 series, no standalone films**, all with country, year, genres, language, English subtitles, season count, synopsis and poster. No source series-level director, cast or total runtime was verified. Titles include A Good Family, Arctic Circle, Beck, Bordertown, Enemy of the People, Freezing Embrace, Greyzone, The Bridge, The Killing, Twin and Wallander. Explicit expiry/restriction notes stay in descriptions. The service advertises US/Canada, but some titles have US-only limits; no per-title playback offers are inferred.

Exports: `data/mhz_choice_movies.json` and `.csv` (legacy movie filename, containing typed series records). SQLite backup before migration/import: `data/movies.before-mhz-choice-2026-10-28.sqlite`. Verification: `data/mhz_choice_import_report.json`. Existing movie/provider/availability values matched the backup after migration, repeat import inserted zero duplicates, and integrity/foreign-key checks passed. All 71 tests passed. UI verification confirmed eleven Series results, zero Films results within MHz Choice, and season/language/genre labels in details.
