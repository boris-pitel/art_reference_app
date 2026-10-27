# Kino collection workflow

Kino discovery uses the official All Films pages in the normal connected browser because direct HTTP requests to the marketing site return 403. No challenge bypass or credential reuse is implemented. Detail enrichment uses public viewing pages without login.

## Browser discovery (Codex browser tools)

1. Open https://watch.kinofilmcollection.com/browse and follow its SEARCH link to https://kinofilmcollection.com/search.
2. Read `#collection-megatray > .carousel__item[data-href]` from the rendered DOM. For each card record the first h3 text as `title`, `.description` text as `summary`, `data-href` as `watchUrl`, and image src as `posterUrl`.
3. For each page record its URL and all pagination anchors whose href contains `page=`, as `{text, url}`. Follow the observed `»` link, inspect the resulting page, and repeat until no next link remains. Check for repeated page URLs and save progress after each page. Ignore Recently Added cards outside `#collection-megatray`.
4. Save an object `{providerId:"kino", collectedAt: ISO_TIMESTAMP, pages:[{url,items,pagination}]}` to `data/kino_catalogue.json`. Preserve actual observed URLs, texts and collection time. Never mark a partial traversal complete.

This is a browser DOM export, not an authenticated API scrape. The collector checks page numbering, the complete next-link chain, duplicate watch URLs, valid card fields and freshness (24 hours). The initial verified snapshot contains 554 unique URLs across ten pages (nine with 60 records, the last with 14). This count can change.

## Enrich and import

```powershell
node cli.js collect kino --limit 12
node cli.js validate kino --input data/kino_sample.json
node cli.js collect kino
node cli.js validate kino
node cli.js import kino
```

Use `--catalogue PATH` for an alternate browser snapshot and `--refresh` to bypass per-film checkpoints. Trial files cannot be imported. Details are cached for 24 hours under `data/kino-cache/`. Full successful exports are `data/kino_movies.json` and `data/kino_movies.csv`; failures go to `data/kino_incomplete.json` without replacing a successful export. Resolve source failures and retry with checkpoints before importing.

Movie identity currently uses the public watch URL path rather than title. A future slug change needs reviewed reconciliation. Raw card/header/main-video evidence is preserved in JSON. Main-film runtime is read only from an unambiguous matching video title; trailers and extras are excluded. Missing fields remain unknown. The combined language/subtitle text is preserved; explicit English subtitle/intertitle evidence is stored separately, without inferring spoken languages from ambiguous strings. Region offers remain unverified.
