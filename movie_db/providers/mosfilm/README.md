# Mosfilm

Source: https://www.mosfilm.ru/cinema/films/

Run from movie_db:

- node cli.js collect mosfilm
- node cli.js validate mosfilm
- node cli.js import mosfilm

Use --limit N for a sample (cannot be imported); --refresh bypasses detail caches. Collection uses the public site's observed AJAX contract: component_code=catalog-filters and page. It reconciles unique slugs against the declared total and stops on changed totals, duplicate pages or missing metadata. Detail requests are paced at least 350 ms apart with two workers and cached for seven days. Retry resumes from those caches. Exports live in data/mosfilm_movies.json and a UTF-8 CSV at data/mosfilm_movies.csv; a failed run writes mosfilm_incomplete.json and cannot be imported.

The full public studio catalogue is inspected, importing only pages with published player sources. The site's Watch online flag is not sufficient: it omits some pages that publish players (including Stalker during investigation). Non-playable catalogue pages are listed as exclusions. Each imported title must publish a player source linked from its Watch film control; exceptions are recorded in the export. Watch links point to official film pages, where the viewer chooses the studio's player. No videos are downloaded. Provider identity uses the page slug; repeat imports update existing listings.

Russian titles, descriptions and credits are preserved. Known Russian genre and subtitle-language labels are mapped to English; the original facts and player URLs stay in rawSource in the export. Release year is distinct from restoration year. Country is only extracted from an explicit production-country field, never award locations or inferred from release year. Missing country displays as unknown. Subtitle languages are extracted when explicitly listed in the film facts; audio languages are not guessed. Explicit serial metadata or a television-film classification with more than two episodes is labelled series; individual multipart-film pages remain individual listings. Playback and regional availability are unverified; subtitle listings are provider metadata, not playback tests; no country-specific availability offers are created.

The current local I-search model is optimized for English; Russian plots may produce weaker semantic matches. Ordinary title/director/cast searches work with Cyrillic metadata. Mosfilm names in Cyrillic are not automatically merged with Latin-script credits from other providers.
