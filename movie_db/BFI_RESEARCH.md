# BFI Player investigation

Checked October 27, 2026. Research only; no BFI collector or database import performed.

## Verified access and regional scope

- Main UK site: https://player.bfi.org.uk/.
- Help: https://player.bfi.org.uk/help. It states that this service's films are licensed for UK viewing only. Subscription, rentals and free content are separate access types. Amazon/Apple channels are separate services/accounts. Do not combine catalogues or infer US availability from UK site access.
- Public catalogue and film metadata are accessible locally without login. The search page displays a US visitor message pointing toward the separate BFI Player Classics service; that service has not been investigated here.
- Official Subscription A–Z link: https://player.bfi.org.uk/search/subscription?availability=1&q=&sort=title. Rental A–Z uses /search/rentals. The HTML is a JavaScript-driven search shell.

## Public search source

- Page settings publish `esUrl`: https://search-es.player.bfi.org.uk/prod-films/_search.
- Public site JavaScript uses read-only POST search requests with the catalogue pillar, availability start/end ranges, offset/size and sort_title. No authentication credentials were used.
- A one-record read succeeded. The unfiltered search total is a lower bound (10,000+, relation gte), not an exact current-film inventory.
- Reproducing the site's live-window filter (`availability.value < snapshot UTC time`, `availability.end_value > snapshot UTC time`) and exact pillar filter, with `track_total_hits=true`, returned exact counts (relation eq):

| Pillar | Currently listed records |
| --- | ---: |
| subscription | 524 |
| rentals | 1,814 |
| free | 8,217 |

Counts are dated search-index observations. They include shorts, introductions, documentaries and archive footage; they are not counts of unique feature films. The free catalogue is particularly broad. Availability sentinel values and boundary/time-zone behavior must be reviewed before implementation; do not assume a positive listing means playback is verified.

- Small pagination test succeeded: offset 0 returned 2073 and 20th Century Women; offset 2 returned 29 Hour Long Birthday and The 400 Blows, using sort_title ascending. Full traversal and unique-count reconciliation are not yet done.

## Metadata

- Search records include nid, uuid, title, original_title, URL, pillar, created, standfirst, country, duration, image, genre, cast, director, price, availability start/end, release_date/decade, archive/fiction indicators, captions and audio description flags.
- `nid` supplies a provider record identity; do not use title equality to merge records across pillars or other providers without review.
- Sample public detail: https://player.bfi.org.uk/subscription/film/watch-the-shrouds-2024-online. Verified title, 2024, director David Cronenberg, Canada, English, 120-minute runtime, synopsis, cast, Horror genre, certificate, closed-caption accessibility and artwork. Main film ID 17301 is explicit in public markup.
- Search sample: A Night of Knowing Nothing, nid 16525, subscription URL, duration 99 (minutes), director Payal Kapadia, country France, Drama-documentary, captions true, audio description false, a dated availability window.
- Caption/audio-description booleans do not establish subtitle language. Production country is not an availability country. Rental price should remain separate from subscription access; the current offer schema has no price/currency fields.

## Recommended next step

Start with the 524-record subscription catalogue. Traverse with stable ordering, reconcile exact totals and unique IDs, preserve raw metadata/windows and fetch a varied detail-page trial for languages and missing fields. Separate shorts/introductions where supported by evidence; do not call all records feature films.

Then validate and import through the existing pipeline. Decide explicitly whether to record UK catalogue offers based on source windows plus the service's stated territory, while keeping that separate from an actual UK playback test. Rental/free catalogues can follow as distinct access types; any same-movie overlap needs reviewed linking.

This is an endpoint used by the public site, not a documented supported developer API. Keep its query logic isolated in a BFI adapter. No video streams or subscriber-only material were accessed. Inspection snapshots are under ignored data/bfi-research/.
