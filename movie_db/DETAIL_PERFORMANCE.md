# Movie details performance

Movie details previously called `browsing.groups()`, which loaded the entire
browsing snapshot, including actors, providers, language facets and style counts.
External database updates invalidated that snapshot even when work identities
were unchanged. A cold grouping request measured 8,852 ms on the live Intel Mac.

`createTitleGroupCache` now supplies work identities independently of the browsing
snapshot. It reads only movie identity columns and TMDb/IMDb identifiers. It
checks SQLite data_version and total_changes, and compares the grouping inputs
before rebuilding. Plot, subtitle and offer updates therefore retain the groups;
identity changes still rebuild them. Browsing and details share this cache.

Live Mac measurements on November 28, 2026:

- Cold identity construction: 1,741 ms.
- First HTTP details request after service restart: 1,954 ms.
- Subsequent tested HTTP requests: 29–39 ms.
- Simulated revision change with unchanged live identity inputs: 718 ms,
  preserving the same groups. This check used a read-only database wrapper.

These are server/local HTTP timings, excluding internet latency and poster loads.
The first request after restart or an actual identity change can still be slower.

Validation: 337 tests passed locally; nine focused tests passed on the Mac,
including grouping isolation, unrelated external updates, identity changes from
both database connections, browse behavior and ratings. The guarded deployment
helper is `scripts/deploy-detail-cache.cjs`; it checks old source hashes, backs up
replaced files, tests, and restarts only the Mac catalogue service.
