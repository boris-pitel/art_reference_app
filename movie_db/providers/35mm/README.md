# 35mm.online film catalogue

Scope: English VOD features, documentaries and animation. Newsreels, children's programme sections, theatre, audio, education, licensing and purchase pages are outside this initial scope.

```powershell
node cli.js collect 35mm
node cli.js validate 35mm
node cli.js import 35mm
```

Collection discovers category filters from public content responses and passes them in the `x-origin-url` header used by the site. It checks every search page, page sizes, stable totals, scope, CMS IDs, canonical URLs and detail playback IDs. The catalogue is freshly checked each run. Cross-category duplicate CMS IDs stop collection for review rather than creating duplicate records.

Details use four workers with spaced requests, timeouts, bounded retries and Retry-After delays. Responses are cached in `data/35mm-cache/` for 24 hours, keyed by API URL plus origin header. Rerun to resume after an error; `--refresh` bypasses detail caches. `--limit 8` exports an evenly spaced detail trial after checking the entire catalogue. Trials and incomplete exports cannot be imported.

Complete output: `data/35mm_movies.json` and `.csv`; inventory: `data/35mm_catalogue.json`. Samples and failures use separate files, preserving the last complete export. JSON retains full source content and metadata evidence. All generated data is ignored by Git. The CLI imports transactionally through shared validation; repeat imports update the same CMS IDs.

Production year comes from `year`, separately from premiere. Detail runtime is minutes; card seconds are not substituted. Explicit Director and Cast credits are kept separate from other crew roles. Blank genre labels are removed, known Polish/English language codes are normalized, and missing fields remain unknown. Blank detail titles may use official SEO metadata only when its canonical URL matches. Series, packages and non-video records are explicitly excluded and counted; every source item must reconcile to an exported or excluded entry before a full export is marked complete.

No playback offers are inferred from catalogue membership, production country, null price, or generic subscription labels. Access may be free or paid and region-dependent. This adapter collects anonymous metadata without signing in, purchasing or playing videos.
