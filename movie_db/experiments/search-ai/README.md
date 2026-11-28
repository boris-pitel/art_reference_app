# Offline search model trial

This experiment compares Frame's current search with Qwen3 14B running on a
temporary rented GPU. Production Frame never imports these modules or calls the
external model. The user authorized a $10–$20 trial and explicitly approved
transmitting the queries, movie metadata, plot descriptions and short subtitle
excerpts to the rented Runpod machine. Accounts, watchlists and categories are
outside the export queries.

## Evaluation

The approved corrected retest uses `cases-v4.json`: the original 20 queries plus
10 fresh, plot-informed examples reported as a separate `fresh` cohort. This is
a convenience sample, not a blinded generalization test. Freeze production data
locally with `node experiments/search-ai/freeze.js` before preparation. V4 now
defaults to `data/ai-search-trial-v4-frozen/`, using copied catalogue film tables,
semantic index and synchronized candidate cache. Both baseline and expansion
execute the same local retrieval and rank code against this fixed snapshot.
The subtitle importer continues independently; no personal account tables are
copied into the trial catalogue, and no full database is uploaded.

Run `prepare.js`, then `run.js 30`, then `summarize-v4.js`. The runner is bounded
to 95 minutes and 960 requests. This does not stop Runpod billing: actively stop
and verify the Pod within 105 minutes of rental start under the approved $2 cap
at the observed $0.89/hour price. Stop earlier when finished or blocked. Do not
restart a paid machine before preparation succeeds.

`cases.json` holds 20 queries and locally verified expected film identities.
Equivalent provider listings are accepted via their TMDb identity. The model
never receives expected IDs, desired ranks, or baseline scores. Candidate order
is shuffled deterministically. Casablanca and Sebastian Cole were manually
enriched before this trial; those two cases are flagged separately in reports.
Their success alone must not be presented as general evidence of improvement.

1. `node experiments/search-ai/prepare.js` records the unchanged Frame baseline
   and freezes candidate evidence in `data/ai-search-trial-v4/`. It checks that the
   search index generation stays constant. It reads the catalogue and index and
   writes only trial artifacts.
2. Start Ollama on the rented machine using `setup-remote.sh`. The official
   installer is downloaded from ollama.com; its SHA-256, installed version and
   model digest are recorded on the remote machine. Ollama binds to loopback,
   uses one request at a time and an 8192-token context. Models remain local to
   the rented machine; no hosted inference API is used.
3. Forward laptop `127.0.0.1:11435` to remote `127.0.0.1:11434` over SSH.
   `FRAME_TRIAL_OLLAMA_URL` accepts loopback endpoints only.
4. `node experiments/search-ai/run.js 5` runs the first five cases. Use `20` for
   the whole set. The model suggests up to two query rewrites and optionally up
   to three film titles. Existing local retrieval supplies additional candidates;
   expected answers are not injected. The model scores evidence for up to 120
   distinct works in batches of four. Rewritten queries, guesses, candidate
   coverage, ranks, timings and model-provided reasons are saved for review.
5. Results are checkpointed per request and per case. Resuming reuses requests
   only when the exact prompt, options, schema and model digest match. The run
   has a two-hour/640-request ceiling; this does not itself stop GPU billing.

Artifacts: `data/ai-search-trial/manifest.json`, per-case JSON evidence,
`*.interpretation.json`, `*.expanded.json`, `*.batch-*.json`, `gpu-results.json`.
The SSH private key and connection state also live in that ignored data folder;
do not publish or print them. No database or user-data file is uploaded wholesale.

## Limits and review

This is a small positive-case pilot, not a representative blinded evaluation.
The first five cases are development cases; the remaining 15 are held out while
the pipeline is adjusted. Protocol v1 query rewriting failed to retrieve
Sebastian Cole, so v2 adds model-generated phrase searches over existing FTS
without the embedding similarity floor. V3 backs overlong model phrases down to
three-word phrases. The expected film is never injected. V3 is fixed before the
15 held-out cases, and reports record a hash of its code and case definitions.
Partial v1 checkpoints are archived under `data/ai-search-trial/pilot-v1/`.
Some queries were written from catalogue plots; others are actual user queries.
Both interpretation and reranking change, so this measures the combined pipeline.
Model title guesses use pretrained knowledge; grounded reranking is a separate
stage. Inspect reasons for invented details or repetition of inaccurate user
clues. Do not deploy its explanations directly as verified metadata.

Report top-1/top-5/top-10 accuracy, candidate recall before and after expansion,
regressions, warm and cold timings, and the separately flagged enriched cases.
An absent film cannot be fixed by reranking alone. A correct title appearing in
the pool but being scored poorly indicates a different problem.

## Rental and cleanup

On November 20, the allocated Pod was `frame-search-ai-trial`, ID
`c6kq1o9s5stqfr`, one RTX 4090 (24 GB), 50 GB temporary container disk and no
persistent volume, approximately $0.90/hour. The user deposited $10 once.
Connection details and timestamps are in `data/ai-search-trial/rental.json`.
The account SSH key is named `Frame AI trial — Nov 20`.

The attempted three-hour stop guard uses Runpod's preconfigured Pod-scoped key.
A read-only `get pod` verification returned Unauthorized; automatic stopping is
not proven. Do not rely on the guard as a spending cap. Actively finish the run,
save the reports locally, stop the Pod and verify its stopped state in Runpod.
Avoid leaving a rented GPU running between chats. Stopping erases the temporary
container disk, including downloaded software/models; reports are on the laptop.
Do not stop Frame, its media process or the subtitle importer for this trial.

## Completed result (November 20)

All 20 v3 comparisons completed. Correct film in the top five improved from
12/20 to 17/20 overall; the 15 held-out cases improved from 10/15 to 12/15.
Sixteen films ranked first. Fresh held-out median wall time was 104.8 seconds.
The Godfather was dropped during candidate fusion. Both quote cases regressed:
His Girl Friday 1 → 53 and Night of the Living Dead 11 → 28. Read-only diagnosis
confirmed that the correct His Girl Friday subtitle passage existed, but none of
the three selected evidence clips contained Archie Leach. Preserve baseline
candidate recall and include explicit dialogue evidence before another test.
Do not present these results as proof that larger hardware alone fixes search.

The Pod was stopped in Runpod. The console showed compute and container storage
"Not running", total $0.00/hour and $9.16 credit remaining: approximately $0.84
used from the initial $10 deposit. No persistent volume was configured. The SSH
tunnel closed when the Pod stopped. Models/installer artifacts were temporary;
model version/digest and installer hash were saved locally before stopping.

Final artifacts:
- `data/ai-search-trial/gpu-results.json`: complete model outputs and timings.
- `data/ai-search-trial/summary.json`: aggregate and per-film comparisons.
- `output/frame-ai-search-trial.html`: readable comparison report.
- `output/runpod-trial-stopped.png`: console proof of stopped state and balance.

This model remains experimental; production Frame was not switched to it.

## V4 input fixes (November 20, not GPU evaluated)

V4 retains every original candidate work and adds at most 40 new works. Strong
exact, close, or distinctive dialogue matches take precedence over semantic-only
subtitle clips. Excerpts are cropped around that evidence. The archived V3
source is in `data/ai-search-trial/protocol-v3/`; its results remain unchanged.
New preparation and runs default to `data/ai-search-trial-v4/` (override with
`FRAME_TRIAL_DIR`). Existing historical artifact paths above describe V3.

`node scripts/check-search-inputs.js` verifies the two quote evidence cases and
baseline candidate retention against actual local data, without renting a GPU.
These checks passed, including retention of The Godfather; they do not establish
new model accuracy or latency. A new model run is still needed to measure V4.

Separately, production local retrieval now adds bounded rare literal phrase
matches to existing candidates. It keeps the semantic floor and country filters;
it does not call the experimental model or an external AI service.

Official references:
- https://ollama.com/library/qwen3:14b
- https://github.com/ollama/ollama/blob/main/docs/api.md
- https://github.com/runpod/runpodctl
- https://www.runpod.io/product/cloud-gpus
