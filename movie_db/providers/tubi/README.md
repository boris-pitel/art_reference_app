# Tubi Russian-language films

Live import on November 28, 2026: 366 US Tubi listings, 279 linked to existing
films and 87 new films. All 12 identity reviews were resolved: five Mosfilm
translations linked to existing films, seven unrelated title collisions kept
separate. Existing movie metadata was preserved. No subtitle requirement or
minimum feature-film runtime was imposed.

Scope: TMDb/JustWatch US movie discovery for provider 73 and original language
`ru`, followed by a per-title availability check. This does not guarantee Russian
audio on every Tubi edition. The six pilot links were checked directly and
reported Russian audio with stream resources; full video playback was not tested.
Those six listings have direct Tubi links. Other listings use TMDb's regional
watch page, where users choose Tubi. Offers are labelled free with advertisements.

`scripts/prepare-tubi-russian.js` prepares the validated snapshot from the saved
discovery and pilot data. The live Mac files are under
`data/tubi-russian-import`: snapshot, reviewed identity decisions, plan, import
audit, index report, and live checks. Prepare/collect is separate from import.

Run `node providers/tubi/import-russian.js` from the live Mac app for a plan;
add `--apply` to import. Do not run against the stale Windows catalogue. The
importer takes a SQLite backup, preserves existing film metadata, records source
identity/subjects/ratings, and uses exact external IDs or independently supported
title matches. Reviewed mappings are guarded by prior title/year/director values.
Generic CLI imports are blocked to avoid bypassing those matching safeguards.

After importing, incrementally publish the selected plots with
`isearch/update-movies.js`, then update the compact retrieval cache with
`scripts/build-isearch-retrieval.js`. This deployment indexed/refreshed 116
passages and verified all 87 new film IDs in the index. Only the Mac catalogue
service was restarted; playback and subtitle supervision were left running.

Verification: 12 focused parser/matching/ratings/metadata tests passed. Live API
checks confirmed 366 distinct Tubi films and US offers, provider-filter results,
the direct Tubi link for Связь / The Connection, I-search visibility, and unsigned
public access denied with 401. Previous English title Hard to Be a God was
preserved. New-film list: `output/tubi-new-films.csv`.
