# MHz Choice — Nordic Noir

Investigated and imported October 28, 2026. The user selected the noir theme and explicitly approved films and series with clear labels. Initial scope is the official Nordic Noir collection, not all MHz Choice programming.

## Sources and metadata

- https://watch.mhzchoice.com/genres — official genre index, including Nordic Noir, Mystery, Drama-Crime and Thrillers.
- https://watch.mhzchoice.com/nordic-noir — eleven public series cards on one terminal page, each with a stable numeric collection ID and source type `series`.
- https://watch.mhzchoice.com/a-good-family — verified series identity and example header `DRAMA - CRIME | FINLAND | FINNISH WITH ENGLISH SUBTITLES | TV-14 | 2022` plus synopsis, artwork and one available season.
- https://mhzchoice.com/ — service advertises US and Canada; catalogue differences apply. The Nordic Noir Greyzone description explicitly restricts that series to the US. Expiry notices are preserved verbatim in descriptions, not interpreted as permanent availability.

Direct public HTML works without login. Collection metadata belongs to the series; episode runtime/credits are not promoted to series fields. Beck's header wraps before its year, so multiline production headers are supported. Provider-supplied years remain source years rather than independently verified original premiere dates.

## Imported scope and verification

Eleven series: A Good Family, Arctic Circle, Beck, Bordertown, Enemy of the People, Freezing Embrace, Greyzone, The Bridge, The Killing, Twin and Wallander. All have explicit production country, provider year, genre, spoken language, English subtitles, season count, description and poster. No standalone films appeared in this collection. Director/cast/total series runtime remain unknown. No playback offers were inferred.

The reusable shared schema migrated from version 2 to 3 after a SQLite backup. `content_type` and `season_count` support future providers. Film/Series labels and a Type filter appear in cards/details; filters persist in the URL. Previous 11,674 records and all 538 availability offers match the pre-migration backup. Database now contains **11,685 titles across eleven providers**, including eleven series. Missing-country count remains 2,291.

JSON/CSV and source manifest are in ignored `data/mhz_choice_*`, cache in `data/mhz-choice-cache/`; backup is `data/movies.before-mhz-choice-2026-10-28.sqlite`. Repeat import inserted zero duplicates, metadata comparisons and integrity/foreign-key checks passed, and all 71 tests passed. Browser verification confirmed eleven Series results and zero Films results for this provider, plus correct season/genre/language/subtitle display. Screenshot: `data/mhz-research/app-series-details.png`. See `providers/mhz_choice/README.md` for refresh commands. No subscription, signup or playback was used.
