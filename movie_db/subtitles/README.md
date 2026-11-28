# Subtitle imports and search

## Catalogue import with automatic recovery

Run `npm run import:catalogue` from `movie_db` for the full catalogue importer with a supervising process. Use this command for future long imports instead of launching `import-catalogue.js` directly. It reuses the existing staging database, outcomes and cached SRT files. Completed and staged films are skipped on restart, and pending tracks are published before normal work resumes.

The supervisor restarts crashed workers and temporary failures after 30 seconds, then 1, 2, 4, 8 and at most 15 minutes. Progress resets the consecutive failure count. Eight failed attempts without progress stop the supervisor for investigation. Authentication/permission errors, a full disk and detected database corruption stop immediately when reported by the worker. API `Retry-After` delays are honored. Daily quota exhaustion waits until the reported reset plus 30 seconds; when no future reset is available, it waits until the next UTC day. The same supervisor then resumes automatically.

`data/subtitles/opensubtitles/catalogue-import-status.json` contains worker progress. `catalogue-import-supervisor-status.json` contains retry state and the next attempt time. Separate SQLite locks prevent duplicate supervisors and duplicate import workers. Press Ctrl+C in the supervisor terminal to stop gracefully after the current film and publication. Keep the supervisor process running; this command does not install startup services or recover from a computer shutdown. A retry can repeat a quota-consuming request whose response was lost, although completed local SRT files are reused.

The recovery tests use simulated failures and clocks, with no provider requests or quota consumption.

## Archive pilot

Run `npm run import:subtitles` from `movie_db`. The two-item manifest in `pilot.js` uses Internet Archive's English automatic transcripts for *Night of the Living Dead* (1968) and *His Girl Friday* (1940). Their item metadata identifies the films and supplies a public-domain statement. The importer checks that statement and the title/year before downloading a small SRT file. No video is downloaded. These transcripts contain recognition errors and are labelled automatic in results; an item's public-domain statement is source provenance rather than an independent rights review.

Films must already have the matching verified TMDb movie ID, title, year and film type in our catalogue. All matching catalogue entries receive the same transcript, so duplicate provider entries remain searchable. A remake or television series is excluded. Raw files and a run summary are saved in `data/subtitles/`.

The parser handles SRT/WebVTT, HTML formatting, comma/dot timestamps and fractional seconds. It retains timed cues, including zero-duration automatic cues, and removes identical duplicate cues. Reversed timestamps or files without timed text fail the import. Overlapping 100-word passages cover the whole transcript, without the plot index's sixteen-chunk limit. A gap over 30 seconds or a passage spanning over two minutes starts a new passage, keeping distant scenes separate (an individual long cue retains its source times).

`subtitle_tracks` and `subtitle_documents` in `data/isearch.sqlite` preserve provenance, language, transcript quality, cue times, source hashes and local model embeddings. Imports are idempotent. All embeddings for a track are prepared before its transaction replaces the stored passages. Existing plot documents and their readiness metadata remain intact. Ordinary plot rebuilds leave the separate subtitle tables intact. Search workers detect completed subtitle imports and reload their documents. Back up the index together with `data/subtitles/` to preserve the pilot.

I-search considers subtitle passages alongside plots. A literal dialogue phrase with at least three non-stopword terms can qualify directly and receives a ranking boost. A longer phrase (at least six words) may differ by one word, with evidence labelled a close match. Reworded dialogue can also qualify when it contains at least three matching content terms, two rare anchors, high rarity-weighted coverage and three matching adjacent word pairs across a corpus of at least five films. Such results are labelled distinctive wording matches rather than exact quotes. Other dialogue/topic matches retain the semantic similarity threshold. Evidence shows an excerpt, approximate source time range and a source link. Timestamp ranges identify the source release and can differ from another release. Catalogue and personal To Watch filters restrict eligible films before ranking. Ordinary title search remains title-only.

## OpenSubtitles trial

Run `npm run import:opensubtitles -- 20` for up to twenty distinct verified films, prioritizing the two original trial films and Boris's To Watch selections, then filling from catalogue classics. The script reads the API key and application User-Agent from the ignored local `data/subtitles/opensubtitles.credentials.json`. The key is sent only to the official HTTPS API. Subtitle file redirects are checked separately and receive no authentication headers. Nothing is sent to a hosted AI model.

API results must match the verified TMDb film ID and exact production year, be English, full-length, single-file subtitles, and explicitly exclude machine/AI translations. Trusted uploads are preferred. Source metadata and file names are also screened for automatic speech recognition. The stored `human` quality label means a user-contributed file passing these metadata checks, rather than independent editorial verification. This is a limited trial, not a broad subtitle collection.

Raw files and an import summary (including per-download quota reports) are saved in `data/subtitles/opensubtitles/`. Existing local files and unchanged embeddings are reused on a repeat run. Downloads stop on quota/rate-limit errors and quota-consuming requests are not automatically retried. Each film commits separately, so a later failure preserves completed imports. A pre-import backup under `data/backups/` is reused when resuming. When a user-contributed track is committed, the old automatic track for that film is removed in the same transaction; its raw archive file remains available locally. The original `import:subtitles` command remains an archive-source experiment and can reintroduce automatic tracks if run again.

For OpenSubtitles, the legacy `license_url` column holds the service terms reference rather than claiming an open-content license. General access to downloads does not establish permission for unrestricted bulk indexing or commercial reuse. Respect the live account quota; development allowances are temporary. Before expanding, measure relevance, index size and warm search latency. The current semantic worker scans its in-memory documents and will need candidate retrieval for a large subtitle collection. Subtitle updates reload their own passages without reloading all plot vectors.

Sources

- [Night of the Living Dead archive item](https://archive.org/details/Night.Of.The.Living.Dead_1080p)
- [His Girl Friday archive item](https://archive.org/details/his_girl_friday)
- [OpenSubtitles API setup](https://opensubtitles.tawk.help/article/getting-started)
- [OpenSubtitles terms](https://opensubtitles.tawk.help/article/terms-of-service)
