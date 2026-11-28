# BritBox US

Initial import: 523 titles (447 series, 76 films), all with plots and genres; 397 have director credits and 477 have cast credits. All 523 sitemap title pages reconciled without exclusions or duplicates.

`node cli.js collect britbox` exports the official dynamic sitemap's US `show` and `movie` pages. `--limit N` produces a non-importable sample; `--refresh` bypasses the seven-day detail cache. Three workers share a 350 ms request interval with retry/backoff. Region redirects and mismatched title identities fail closed.

`node cli.js validate britbox` and `node cli.js import britbox` use the reconciled complete export. JSON and CSV are saved in `data/britbox_movies.*`; discovery URLs, exclusions, duplicates, errors and source metadata are retained for audit. Completion means every film/series sitemap URL is accounted for, not a guarantee that the sitemap includes every playable title.

Series use their parent show's numeric ID, plot, credits, genres and available season count, even when the hero describes the first season. Individual seasons and episodes are excluded from discovery. Films use explicit movie type and duration. Actor, director and writer roles stay separate. Production country remains unknown unless explicitly sourced; British branding is not production-country evidence.

Public US catalogue pages do not prove current playback access. BritBox publishes `ComingSoon` flags even on established titles (including Vera); the adapter preserves those flags as raw evidence and creates no verified availability offers. No login, playback or OMDb requests are used.
