# HENRI — Cinémathèque française

Scope: **the full public HENRI streaming catalogue**.

```
node cli.js collect henri
node cli.js validate henri
node cli.js import henri
node isearch/update-provider.js henri
```

The collector discovers and deduplicates film links across every collection on the official HENRI index. It saves original HTML under ignored `data/henri/` and exports `data/henri_movies.json`. It skips entries explicitly marked unavailable and fails rather than silently dropping any available film with missing required metadata or an absent official player. Numeric film IDs provide stable provider identities. The manifest reconciles discovered entries against imported and excluded films. `--cached` re-parses saved source pages using their original collection timestamp, without making network requests.

October 31, 2026 snapshot: **416 distinct indexed films, 262 available films imported, 154 explicitly unavailable entries retained in the export's exclusion report, zero unresolved pages**. Collection completeness describes public index coverage, not a permanent availability guarantee. Unavailable films are not presented as watchable catalogue entries.

Metadata includes original titles and synopses, directors, production countries when listed, exact runtimes, posters and explicit subtitle notices. Date ranges retain their original label in provenance; the database year is the beginning of that range. Absent countries remain unknown. No audio language or genres are inferred from the provider's location. The initial six-film Iosseliani import has been expanded in place, retaining the same provider IDs and movie IDs.

The website provides free official Vimeo players. A browser test of *Un petit monastère en Toscane* successfully started playback and its progress advanced before pausing. This is not a regional rights guarantee or a playback test of all 262 titles. US availability remains unverified per title, so no country-specific offers are asserted. English subtitles are explicitly listed for the Tuscany film; Aquarelle lists French subtitles; Avril and Sapovnela specify untranslated dialogue/original versions by the director's request.

SQLite backup: ignored `data/movies-before-henri-20261031.sqlite`. Collection refresh is idempotent through the shared transactional importer. Incremental semantic indexing uses the existing local model, keeping the full index available during embedding. It updates only the selected provider and prunes obsolete chunks for those titles.
