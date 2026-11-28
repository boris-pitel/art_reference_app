# Based on works by

Open More filters → Based on works by, enter an author and press Enter or select
a name suggestion. The URL parameter is `author`; for example,
`https://movies.painterreference.com/?author=Strugatsky`.

This is an AND filter with the other catalogue criteria and I-search. Author
filters persist in shared URLs, reset with the other filters, appear in search
history, and apply when adding an entire result set to a category. Film details
show known source authors as links back to their adaptations.

The feature reads TMDb person movie and TV credits and matches existing catalogue
TMDb IDs. Eligible source roles are Novel, Book, Short Story, Theatre Play, Comic
Book, Graphic Novel, Poem, Opera and Musical. Writer, Screenplay, Story and
Characters alone do not prove a literary source and are excluded. It does not
create new movie records or modify plots, title/year metadata, or search vectors.
Coverage depends on source-credit metadata and verified catalogue external IDs;
missing credits or films absent from Frame will not appear.

Reviewed missing source credits can be stored with evidence in
`literary_source_overrides`. The combined `literary_all_source_credits` view
feeds both author filtering and movie details; upstream credit refreshes never
delete these reviewed corrections. This does not broaden the accepted roles.

November 28, 2026: corrected German's Hard to Be a God (catalogue 9994) with
verified TMDb identity movie:110402, and added evidence-backed Novel credits for
both brothers on Planet Saraksh (53291, movie:1114631). Live author search now
returns six entries, including the alternate Saraksh edition. Both film details
show both authors. Five author tests passed, including override persistence after
refresh; live unsigned access remains 401. Only the Mac catalogue was restarted.
The application script is `scripts/fix-strugatsky-attributions.cjs`; it preserves
the prior code and affected record values on the Mac before applying changes.

Profiles, aliases and source credits are stored in the live Mac catalogue's
`literary_*` tables, with indexed source-identity joins. Metadata responses are
cached under `data/literary-author-cache` for seven days. Known names and prefixes
use the local cache; unknown author queries use the existing TMDb credentials.
There are at most two simultaneous lookups, and duplicate queries share work.
Exact canonical full names take precedence over partial names; Stephen King
must not accidentally include Stephen King-Hall. No external AI is used.

Validation covered source-credit and identity matching, duplicate works, aliases,
failure recovery, cached lookups, exact-name disambiguation, combined country/type
filters, I-search, categories, film details and search logging. Existing browse,
director-hint, server, category, hint, TMDb and search-log regressions passed. The
synthetic UI's suggestions, selection, four matching cards and author detail
links were checked in the browser.

Live verification on November 26, 2026 found four Strugatsky adaptations and 19
Dostoevsky titles. The Strugatsky I-search test returned only an eligible work;
unsigned public access remained denied with HTTP 401. Deployment restarted only
the Mac catalogue service. Backups are sibling `author-filter-before-*.tar` files
under `/Users/dpitel/FrameTrial-20261124`; the private live-check report is
`author-filter-verification.json` in that directory. Windows production remains
stopped, and the synthetic Windows preview was stopped after UI checks.
