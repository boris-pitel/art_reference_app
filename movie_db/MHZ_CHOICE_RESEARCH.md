# MHz Choice — full catalogue

Investigated and imported October 28, 2026. The initial eleven-series Nordic Noir scope was expanded at the user's explicit request to the full public catalogue, with genre and plot extraction alongside discovery. Current import: **325 titles: 314 series and eleven films**. Initial research below is retained as history; expansion results follow.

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

## Full catalogue expansion

Browse reconciles to 83 named rows plus one featured carousel (84 total). The official `/all-series` A–Z index has 324 cards across fourteen pages; Browse supplies additional titles. Recursive traversal covers 101 collection/category indexes and 140 pagination responses. Sixteen labelled country grids are empty in the observed catalogue, recorded as source limitations. Manifest: `data/mhz_choice_full_catalogue.json`; browser index: `data/mhz-full/browser-browse.json`.

The union reconciles 385 candidate IDs to 325 imports and sixty exclusions: 57 episodes already represented by their parent series and three promotional clips. Five direct OSS 117 films in A–Z are retained. Six movie landing pages resolve to their main-feature videos; extras are excluded. Film IDs use `video:ID`; existing series IDs remain. Dubbed listings remain separate versions. Montalbano and Me is explicitly Episode 40 in Detective Montalbano, while the official programme guide identifies Academic Crime as a Don Matteo episode. Exact evidence guards these reviewed exclusions.

Genre, full plot and country are now present for **325/325**. Three source gaps were filled using official country/genre categories, preserving evidence. Audio language is present for 318, subtitles for 284, source year for 302, director for eleven and cast for six. Wales/Scotland/Gaelic are preserved as provider labels. Country-slot language typos do not invent audio languages. Beck/Maria Wern's wrapped TV-rating/year lines now parse cleanly. Raw headers remain unchanged; upload dates are not production years. Full plot paragraphs stop before metadata sections, and unrelated titles never receive a blanket Nordic Noir genre.

Backup: `data/movies.before-mhz-choice-full-2026-10-28.sqlite`. Import added 314 and updated the original eleven; repeat imports added zero. Exported scalar/array metadata and runtime match SQLite, integrity/foreign keys passed, and original Noir IDs remain. Other providers and all 538 offers match the backup. Database total: **11,999 titles** across eleven providers; unknown countries remain 2,291. All 88 tests passed. Browser confirmed 325 total, 314 Series and eleven Films; genre and plot are visible in details. Screenshot: `data/mhz-full/app-genre-plot.png`. No login/signup/playback was used and title-specific viewing offers remain unverified.
