# Search history

The catalogue owner can open `/admin#searches` to review individual searches.
Entries include the authenticated email, time, search type, query, selected filters,
result count, HTTP status, elapsed milliseconds and any returned error message.
Catalogue searches, I-search, quoted dialogue and Find similar are covered.

History starts with this deployment. Previous activity totals do not contain the
original queries and cannot be converted into historical search entries. Entries
are retained for 90 days and shown in pages of 50, with user, text and type filters.
No matches and failed requests are included. Autocomplete, unfiltered browsing,
additional result pages and rendering an I-search result set are excluded.

The table is `frame_search_log` in the live Mac's `data/movies.sqlite`.
Authentication cookies, tokens, request headers and lists of private saved-film
IDs are not recorded. Only whitelisted filter fields are retained. Recording
failures do not fail the search response. Older entries are removed on the first
logged search each day and excluded from reads after the retention period.

Validation: seven search-history, administration and server tests passed, covering
retention, pagination, Unicode text filters, zero results, error logging, correct
I-search result counts and owner-only access. The synthetic UI and I-search filter
were checked in the browser. A live I-search on the Mac returned HTTP 200 and its
query, country filter, 150 returned results and duration were recorded correctly;
unsigned public access to the history returned HTTP 401. Only the Mac catalogue
service was restarted for deployment; playback and subtitle importing continued.
