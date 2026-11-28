# Similarity review pilot

## Balanced 30-film experiment (November 14, 2026)

Run `node scripts/prepare-balanced-theme-sources.js`, then `node scripts/experiment-balanced-themes.js` from `movie_db`. Both use local catalogue data and the existing pinned MiniLM cache; no hosted inference is used. The sampling manifest, editorial proposals and fixed evaluation protocol are in `isearch/benchmarks/balanced-theme-*`. The experiment is isolated from the live search and profile store.

The set contains six films in each of five sampling strata. Twenty development films select the configuration; ten reserved films check it afterward. Sampling strata and film metadata never enter the alignment score. Two development-positive judgments and two approved profiles come from the owner. Other profiles and pair judgments are editorial hypotheses. Sources and exact quotations are retained, but quotations do not validate interpretation or centrality.

The experiment compares whole-profile averaging, individual theme alignment, and development-only background centering on the **same** curated profiles. Alignment uses specific theme labels, central/supporting importance, greedy one-to-one matching and weighted coverage; generic labels, context-only labels and supporting-only overlap cannot qualify. The existing live algorithm is unchanged.

Outputs are in `output/balanced-theme-experiment/`: `preregistered.json` saves profiles and protocol before scoring; `selected-configuration.json` saves the development-selected setting; `live-before.json` records actual live lists; `results.json` and `report.md` include controls, failures and before/after lists. `first-run-results.json` preserves the first completed run.

Initial outcome: raw theme alignment at 0.55 with minimum weighted coverage 0.15 kept both owner positives and all 13 development positives while rejecting 13 nominated development negatives. On reserved films it retained only 4/9 proposed positives and rejected 12/12 negatives, failing the declared positive-retention gate. The simpler calibrated whole-profile control retained 7/9 reserved positives and rejected 12/12 negatives. Choosing that control *because of* these reserved results would be retuning on the check set; no winner has been promoted to live search.

The experimental Bicycle Thieves list is distinct and focused on economic insecurity, but the missed reserved connections show that the method is too restrictive and sensitive to wording. Passing this small author-curated test would still not validate automatic profile generation or catalogue-wide relevance.

## Earlier five-film worksheet

The five development cases are Persona, Vertigo, Taxi Driver, Bicycle Thieves and Kanal. `benchmarks/similarity.json` records the proposed focus and pairwise comparisons. These are editorial hypotheses awaiting the owner's judgment, not an approved relevance test set. Do not report their outcomes as measured recommendation accuracy.

Run `node scripts/review-similarity.js --label=baseline` against the current server before a change. Use a new label after a change; preserve the original snapshot. Reports in `output/similarity-review/` contain the actual API results, timing, canonical-work-aware comparisons, and a Markdown worksheet. Mark recommendations strong, reasonable or misleading, with a reason. The mechanical regression tests are separate from those judgments.

The safe production change from this investigation removes a synopsis repeated verbatim inside another listing's longer description from the source reference. It does not establish the film's central themes and does not change ranking weights. Tests cover both listing orders and preserve independent descriptions.

Rejected or unpromoted experiments are isolated under `scripts/similarity-experiments/` and invoked explicitly by `experiment-*-similarity.js` or `experiment-story-fields.js`. They are not imported by the server or search worker:

- Plot-only / symmetric-description vectors: remove title and cast metadata from comparison, but can still reward shallow role or location similarity.
- Separate plot/subject channels plus a subject-only full-text shortlist: retrieve otherwise missed matches such as 3 Women, but have not demonstrated a sufficient general ranking improvement. Subject tags are not reviewed central themes.
- A local STS sentence-pair model: initially took about 13–46 seconds for 100 pairs. An early experiment also exposed concatenated-pair truncation, which could erase the candidate for long source text. Later code budgets each side separately. The unbalanced run is not evidence of model quality. Even the short-reference Persona trial remained dominated by caregiving stories, so this model was not activated.
- An explicit thematic-focus query: broad abstract phrases alone were insufficient with the current retrieval model; this was not added to the UI.

The optional pair-model download uses the official [cross-encoder/stsb-distilroberta-base repository](https://huggingface.co/cross-encoder/stsb-distilroberta-base), pinned revision and LFS SHA256 validation. Its manifest is under ignored `data/similarity-model/`; scoring code disables remote models. No film text is sent to an inference service. The live app continues to use its existing local MiniLM model; experimental models and caches are not loaded by it.

Existing short synopses often describe occupations or events without explaining identity, performance, or a character's relationship to those facts. The review report audits the available sources. Richer sourced thematic descriptions and approved judgments are still needed before calling a broad automatic theme-ranking change successful.
