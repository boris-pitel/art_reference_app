# Intelligent search

Subtitle dialogue is available through a limited OpenSubtitles trial and an archive-source experiment. See [subtitle import and provenance](../subtitles/README.md). Subtitle evidence is labelled separately from plots and includes approximate timestamps. Exact phrases, close long phrases and strongly anchored distinctive dialogue have explicit evidence-based ranking exceptions to the topic similarity floor described below.

I-search uses the meaning of saved descriptions and metadata. It is independent of OMDb enrichment: neither indexing nor searching imports the OMDb client or consumes OMDb requests. No queries or movie descriptions are submitted to a hosted model. The first index build downloads public model files; subsequent query inference is restricted to local files with remote loading disabled.

## Setup and update

### Quoted dialogue

Put remembered dialogue in straight double quotes (`"There comes one of them now"`)
or curly double quotes. Quoted searches require evidence in indexed subtitles;
plot-only similarity cannot produce a result. Exact wording ranks above close
wording, and an omitted or extra `the` is accepted as a close match while keeping
the order of the other words. A quote consisting only of `the` returns no matches.
Unquoted descriptions continue to search plots and subtitles. A missing subtitle
track can therefore prevent a quoted search from finding a film.

Quoted retrieval uses the literal subtitle phrase plus two corpus-backed rare
anchors for remembered wording differences. It skips the general semantic scan
and broad text routes, retaining all selected country/style/list restrictions.
Multiple quoted fragments must be supported in the same subtitle passage.

Ordinary retrieval also adds at most four literal three-word clues, only when
each occurs in at most 128 passages. These supplement the existing candidate set;
their bounded bonus cannot bypass the semantic floor. Two-word phrase boosts
were removed after local checks exposed ranking regressions.

```powershell
npm ci
npm run index:isearch
npm start
```

The normal index build also prepares the candidate cache. To add/rebuild retrieval for an existing semantic index without re-embedding anything, run `npm run index:retrieval`. An absent or incompatible cache produces that setup message instead of starting a long build inside the first search request.

Netflix imports into the main catalogue reconcile described films and series with the plot index after saving catalogue metadata. The reconciliation embeds only new or changed passages, commits them together, and prepares the search cache. To backfill or resume without contacting Netflix or TMDb, run `node providers/netflix/index-plots.js` from the Frame directory. The catalogue remains the source of truth for retries.

The Mukhtar pilot adds short, reviewed English and Russian synopses based on the official Mosfilm plot. I-search embeds each synopsis separately and keeps the original catalogue description as a passage. Apply the pilot to an existing catalogue with `node scripts/index-mukhtar-synopses.js`, then prepare its candidate cache with `npm run index:retrieval`.

Run `node scripts/benchmark-isearch-clues.js http://127.0.0.1:4320` from the Frame directory to compare the current ranking with a plot evidence check. The experiment uses manually specified clue phrases, looks for them together in an indexed plot passage, and retains the current order among qualifying titles. It reports the target film's rank, top-five evidence coverage, and additional results that would appear under Show more. Mood queries keep the full ranking as controls. The benchmark reads local data and makes no changes to search behavior.

The automatic comparison reuses I-search's literal phrase generator. It chooses a two- or three-word query phrase found in at most one fifth of the returned films' plot text, preferring longer phrases and then fewer matches. It applies the same heuristic to remembered-film and mood queries. The manually reviewed clues measure plot support independently of that selection, and the expected movie is used only to report its rank. This is a local baseline for evaluating clue extraction before adding a model call.

Use `node scripts/benchmark-isearch-clues.js --archived` when the frozen search trial files are available locally. That mode replays the saved candidate IDs against the current plot index and omits live search timing. In this replay, automatic phrases retained Bicycle Thieves at rank 1, left Rear Window at rank 67, and excluded the baseline's first-ranked Kanal and Citizen Kane. Compare any model-based experiment against these failures and measure whether it preserves the intended film.

Use `node scripts/benchmark-isearch-clues.js --luna` from a terminal with `OPENAI_API_KEY` to run the model comparison on those archived cases. It sends the benchmark query and up to three short indexed passages per candidate to GPT-6 Luna, in batches from the first 80 results. A candidate moves ahead only when the model cites text found in its own passages. The benchmark retains every original result and reports model time and target rank. It makes no changes to Frame's ranking or databases.

## Candidate retrieval

`data/isearch.sqlite.candidates.sqlite` is a disposable SQLite cache of the original index. It combines an external-content FTS5 text index with per-vector scaled signed 8-bit semantic vectors. Query and passage vectors retain every dimension; quantization reduces the in-memory vector storage to one quarter of float32. The final ranker fetches the original text, provenance and float32 vectors from `isearch.sqlite`, so final similarity scores and evidence use the original data.

Candidate selection merges the best semantic passage for up to 5,000 eligible films with up to 1,200 general text matches and up to 1,200 dialogue phrase matches. Exact and WordNet synonym title matches are explicitly included. Semantic candidates use the production-country preference as well. Small filtered scopes containing at most 5,000 passages are read in full, avoiding a global text query and preserving all their passages. Larger scopes restrict text candidates to eligible movies before applying the limit. Personal list ownership remains enforced by the server's eligible movie IDs.

Full subtitle-corpus word frequencies are stored separately in the cache and passed to dialogue ranking. They are not recomputed from the shortlist, which would change distinctive-wording evidence. Source hashes and separate plot/subtitle generation markers update the cache incrementally, including removed rows and reused SQLite row IDs. Source reads are pinned to one SQLite snapshot during a query. Updates are transactional; the primary catalogue, watchlists and original semantic index are unchanged by retrieval builds.

Only compact vectors and identifiers stay loaded between searches; full passage text and original vectors are loaded for candidates. The first real-data cache contains 171,992 passages, about 66 MB of compact vectors, and uses approximately 281 MB on disk. It can be recreated from the original index. It does not require new model files, API keys or subtitle downloads.

This is bounded candidate selection, so deep-tail results can differ from a full scan. Semantic discovery does not require any shared query words. The compact semantic pass still scans eligible vectors linearly; very large subtitle collections may eventually require an approximate-nearest-neighbour index. The benchmark and comparison scripts in `scripts/` record dialogue, scene, mood, synonym-title, country and personal-list examples. Performance comparisons must separate model/cache warm-up from steady-state queries.

The first build takes several minutes on a CPU. It indexes all current titles, including existing extended plots, into ignored `data/isearch.sqlite`. The model is cached under ignored `data/isearch-model`. Both remain separate from `data/movies.sqlite`; indexing does not alter catalogue, availability or To Watch records. Interrupted builds preserve completed embeddings. Re-run the build to resume. Run it again after imports or enrichment: unchanged document hashes are reused; changed/deleted chunks are replaced/removed. Rebuilding is explicit, not scheduled automatically. A ready flag prevents querying a partially updated index.

The pinned model is [Xenova/all-MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2), revision `751bff37182d3f1213fa05d7196b954e230abad9`, using local CPU inference with quantized weights. The runtime is the official [Transformers.js](https://github.com/huggingface/transformers.js) package, pinned by the package lock. This is an English sentence model: English queries and descriptions work best. It does not translate the catalogue, inspect video frames, retrieve missing scenes, or generate plot details.

## Behavior

Complete title matches using dictionary synonyms (for example “red snake” for “Red Serpent”) receive a strong title ranking boost; exact titles receive a larger boost. Synonym title matches still require the semantic similarity minimum. Partial title overlap does not receive this boost.

WordNet 3.1 is the sole synonym source, loaded locally through pinned `wordnet-db` 3.1.14. It contains 117,791 synsets and 146,871 normalized terms. `isearch/synonyms.js` reads words and phrases from each synset, without traversing broader/narrower relationships or merging senses transitively. Query lookup is cached. Regular plural queries also look up their base forms. Dictionary matches boost ranking alongside literal words and appear separately as “Synonyms” in result evidence. They do not bypass the minimum semantic similarity threshold or expand ordinary title search. No index rebuild is needed when upgrading the dictionary.

Type a description in I-search and choose Find matches. Current keyword/director/actor/list/provider/type/genre/country/year filters restrict candidates **before** ranking. A country named in the description (for example Sweden or Swedish) is a ranking preference; use Production country for a strict filter. The default sort becomes Best match. Users can choose chronological sorting among the returned candidates. Clear removes I-search while retaining other filters; Clear filters resets everything. Query and filters are retained in the URL. Existing detail-card links and To Watch continue to work.

Profiles contain title, year, type, country, genres, director, cast, short description and extended plots. Long descriptions are split into overlapping word chunks (up to sixteen per title). Search combines normalized embedding cosine similarity, literal word coverage, exact-title matching and a modest production-country boost. It returns at most 150 closest candidates above a minimum similarity threshold, not an exhaustive list of all vaguely related films. Scores are not confidence probabilities.

Evidence cards quote an excerpt from the selected stored plot chunk and report literal matching words or an actual production-country match. They do not turn semantic similarity into a claim that the remembered scene definitely occurs. Some scenes will not be recoverable from short synopses. Country matching covers common nationality words and catalogue country labels; ambiguous geography or complex negation should use explicit filters.

Model inference runs in a server worker, with a small bounded queue and request timeout, so the main catalogue server stays available. Search workers reload the index after a completed rebuild. The app uses `GET /api/isearch?q=...` with the same filter parameters as the catalogue; errors return actionable messages without blocking ordinary browsing. The local server still binds only to `127.0.0.1`.
TMDB subject keywords, when present, are embedded with each title's plots. Run `npm run index:isearch` after enrichment. The model and semantic ranking remain local; searches make no TMDB/OMDb calls. See [TMDB enrichment](../enrichment/TMDB.md).
Topic matches require cosine similarity of at least 0.32; literal and country ranking boosts cannot bypass that floor. Exact-title queries retain their explicit-title exception. Subtitle dialogue also has the explicit exact, close-phrase and distinctive-wording evidence exceptions documented above. A completed zero-result search, an edited query awaiting submission, or a failed request keeps the grid empty; clearing I-search explicitly restores ordinary browsing. The Bergman director filter plus `holocaust` is a verified negative example.

