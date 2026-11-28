# TMDB enrichment and semantic search

Save `TMDB_READ_ACCESS_TOKEN=...` (preferred) or `TMDB_API_KEY=...` in `movie_db/.env`, which is ignored by Git. Credentials stay on the server and are excluded from reports, cache keys and saved URLs. Get credentials from https://www.themoviedb.org/settings/api. OMDb keys and its daily allowance are separate and unused here.

```
npm run enrich:tmdb -- --plan
npm run enrich:tmdb -- --limit 100 --max-requests 500 --apply
npm run index:isearch
```

For one provider add `--provider britbox`. The generic CLI also supports `node cli.js enrich all --source tmdb --fields description,keywords --limit 100 --apply`. Without `--apply`, results are a preview. `--plan` needs no credential, makes no requests and changes no database tables.

Selection covers all providers, prioritizes thin plots, balances providers within a batch and skips titles with a completed TMDB subject record. A thin plot is fewer than 240 characters or 45 words, considering the longest existing extended plot as well as the provider description. The limit is titles; `--max-requests` separately caps actual TMDB HTTP attempts (default 500). It is not OMDb's daily budget. Public API responses are cached for 30 days; three attempts, 350 ms spacing, timeout and bounded Retry-After waits are implemented. Rerunning resumes from cached responses and skips applied titles. A process lock prevents concurrent backfill jobs. Authentication or budget stops produce a partial report and retain completed results.

Matching requires exact normalized title/original title and year, plus an existing verified IMDb ID, agreement on all listed directors, or at least two cast matches when no directors are listed. Movie and television IDs are namespaced separately. TV uses aggregate credits. Ambiguous matches and conflicts go to the report rather than being applied. No fuzzy title-only matches are accepted.

Backups are created before applying changes. Provider descriptions and saved watchlists are preserved. TMDB's overview is added to `movie_plots` only if the existing plot is thin and the new text is longer; TMDB may provide a shorter overview than the provider and is not a guaranteed source of long synopses. Subjects, their TMDB IDs, title identity evidence, source URL and retrieval time are saved in the provider-independent `movie_subjects` table. Empty keyword lists are recorded as a completed lookup. Reports are in `data/tmdb/`.

Rebuilding I-search embeds verified subjects alongside plots and metadata with the existing local MiniLM model, and only recomputes changed document hashes. Queries use that same model and cosine similarity, with existing lexical/country boosts and catalogue filters. No TMDB or OMDb request happens during a user's search. This is similarity-based discovery, not proof of a depicted scene. Keyword and overview quality affect relevance; a minor subject can still produce a less central match. No special painter category or invented film facts are inserted.

For a complete pass, `node enrichment/tmdb-backfill.js` processes all remaining titles (maximum 50,000 HTTP attempts), saves verified results every 100 titles, and rebuilds I-search when finished. Progress is saved in `data/tmdb/progress.json` and `data/tmdb/backfill-status.json`; full matching decisions are retained in the final enrichment report. The full pass can take hours. Unresolved matches are reviewed again from the response cache if the command is rerun; they are not silently marked as enriched.

Subjects and sourced overviews appear in collapsed sections of the full details card, and subjects are included in semantic I-search; ordinary search matches titles only. The app's Data credits section carries TMDB's required attribution and approved logo. See the [official API documentation](https://developer.themoviedb.org/docs/getting-started).
