# Personal categories

Each signed-in person can create private categories, stored in SQLite and shared across their own devices. A film can belong to multiple categories; membership is independent of To Watch and source/provider availability.

On Browse, use **Manage categories** to create a name such as J. Bond movies. A **Categories** button on each card and movie details lets you add or remove that film. Choose a category in the Category dropdown to browse it with the other filters. Deleting a category removes its membership records, never the movie catalog or media files.

**Add all N results to category** saves the entire current filtered result set, including later pages. For I-search it uses the returned match IDs; it does not reinterpret the query or expand beyond the search's returned matches. The server applies the current filters and account-specific saved-list/category constraints, then deduplicates by film identity. This is a snapshot: later search results are not automatically added.

Storage: `user_categories` is owned by verified user ID; `category_movies` stores membership. All endpoints enforce ownership and same-origin JSON mutations. Categories are not public or shared with other testers. Cross-device access uses the same Cloudflare sign-in identity.

Checks: `node --test test/categories.test.js test/user-watchlist.test.js test/browse.test.js test/server.test.js` — eight tests, including persistence across app restart, account isolation, CSRF, 60-result bulk add beyond a 48-result page, alternate-listing dedup, removals and alphabetical/relevance ordering. Real browser flow tested against a temporary three-film database; no actual user categories were created during testing.

Activated November 16: Frame was restarted with Categories and the new title sort. The old one-time `restart-frame-categories.cmd` helper was guarded to PID 44164 and must not be reused against a changed process. Category controls now work after refreshing Frame. The initial catalog cache load after restart took more than 20 seconds; subsequent category API requests returned in about 109ms. Tunnel and subtitle supervisor were left running.
