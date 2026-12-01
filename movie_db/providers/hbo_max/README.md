# HBO Max US

Run `node cli.js collect hbo_max` or `node providers/hbo_max/refresh.js` from movie_db.

Scans dated US subscription films and series through TMDb/JustWatch provider 1899 (HBO Max). Amazon Channel subscriptions and Cinemax are excluded. This is the indexed availability catalogue, not a guaranteed exhaustive direct export from HBO.

The shared refresh pipeline backs up the database before importing, links verified TMDb identities, preserves existing movie metadata, and records ambiguous matches for review. Missing offers require verification and are not automatically deleted. Repeat runs skip existing listings. Search indexing is a separate post-import step.

Status: data/hbo_max_refresh_status.json. Journals and review records: data/hbo_max_refresh/. Completed discovery snapshot: data/hbo_max_catalogue.json.

After collection finishes, run `node providers/hbo_max/index-search.js` to update I-search for the imported and linked titles. It preserves subtitle passages and the ready index, checks the completed journal, shares the importer lock, and records progress in data/hbo_max_index_status.json.
