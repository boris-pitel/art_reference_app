# Learning catalogue and Proko

The app's Learning section is available at `/learning`. It uses separate `learning_providers` and `learning_courses` tables in the existing SQLite database. Courses are never imported as movies or credited to film directors. The schema and browser API support additional learning providers.

From `movie_db`:

```
node learning/cli.js collect proko
node learning/cli.js import proko
```

`collect proko --cached` re-parses saved sources with the previous source timestamp. The collector reconciles pagination and unique product IDs against Proko's public catalogue total. It skips product bundles because their component courses are already included. Every course's public page is read for instructor/creator, skill levels, full and short descriptions, duration, published/free lesson counts, captions and default displayed price. Guest session credentials from page hydration are not retained in the collection snapshots: only the public course and price objects are saved. No paid video files are downloaded and no purchases are made.

November 1, 2026 snapshot: 130 products discovered, 116 individual courses imported, 14 bundles excluded, zero failed courses. Of these courses, 75 list at least one free lesson; two entire courses are free (Draftsmen Podcast and Proko Course Sampler). The free-content filter also includes the sampler, whose premium-labelled lessons require free enrollment. A paid course with no published lessons is retained and labelled rather than presented as free. Two paid courses are not currently being sold and are labelled accordingly. One course has no named instructor in the source and is left unlisted. Price values are USD snapshots of the default full-course offer; discounts, taxes, availability, course parts and checkout choices may change. Follow the provider link to confirm the current offer. Free samples do not imply that the full course is free. We do not make blanket lifetime-access promises.

Outputs are ignored `data/proko_courses.json` plus sanitized public metadata snapshots under `data/proko/`. Imports validate the batch, use a transaction, preserve stable provider IDs, reject duplicate IDs and ignore stale refreshes. Filters cover search across titles/instructors/descriptions, provider, instructor, level, entirely free courses, courses including free lessons, and paid courses. Browse responses are paginated and omit full descriptions; descriptions load only on opening details.

Learning search currently uses normalized text matching, not the movie semantic model. Learning has its own instructor and level controls rather than film country/director fields. Original Proko descriptions may contain commercial copy. Captions indicate languages listed for the course and do not guarantee that every individual lesson has each language.
