# Filmin Portugal

Provider key: `filmin_pt`. Portugal's public Films and Shorts catalogue is separate from Spain and excludes series. IDs retain the canonical typed path (`filme/slug` or `curta/slug`); review slug changes before refreshing to avoid creating a second listing.

From `movie_db`:

```powershell
node cli.js collect filmin_pt
node cli.js validate filmin_pt
node cli.js import filmin_pt
```

Collection processes saved public-source evidence under ignored `data/filmin_pt/`. It does not bypass the site's HTTP 403 response or automatically operate a browser. For a source refresh, capture the ordinary browser catalogue first, scroll both `/catalogo/filmes` and `/catalogo/curtas` until unique cards reconcile to the advertised totals, and save `catalogue.json`. Read cards with `[itemscope][itemtype="http://schema.org/Movie"]`, retaining URL, name, director, poster and visible summary. Extract large DOM arrays in slices of at most 1,000 because browser output may truncate larger arrays. The manifest must contain `providerId`, `scope: ["filmes","curtas"]`, `complete`, `checkedAt`, and ordered groups `{kind,total,items}` for `filme` and `curta`.

Detail snapshots go in `details/<encoded-path>.json` and contain `{item:{url},canonical,title,hero,lists,details,checkedAt,fullRendered}`. Read only visible DOM: `h1`, its parent text, `link[rel=canonical]`, and `#details-tabcontent` with its labelled `dl` fields. Set `fullRendered` only after the expected rendered detail section is observed. Optional public indexed official-page evidence goes in `indexed/*.json` as arrays of the same snapshots with `sourceMethod: "public_indexed_page"` and source age retained. Prefer browser snapshots. Do not reuse sample research exports as a full inventory.

Record unsuccessful detail retrieval explicitly in `indexed-unresolved.json` as `{checkedAt,urls,reason}`. Only those URLs may fall back to their verified catalogue card. Unaccounted missing pages, mismatched identities, invalid fields or unreconciled counts fail the export. `complete` means complete catalogue coverage, **not** complete detail metadata. `detailCoverage`, `detailFailures` and per-record statuses distinguish browser/basic HTML, indexed detail and catalogue-only records. Empty optional fields remain unknown; no production country or audio language is inferred from the provider's location. Source descriptions and Portuguese genre labels are retained, with country/audio labels normalized and originals preserved in provenance.

Outputs: `data/filmin_pt_movies.json` and `.csv`. Back up SQLite before import. The shared transactional importer prevents duplicate provider IDs and preserves known metadata when a refresh lacks optional values. No title-specific playback offers are inferred (`offers: []`).

October 27, 2026 snapshot: 2,026 films + 408 shorts = 2,434 unique listings; 126 browser/basic snapshots, 676 indexed detail snapshots and 1,632 catalogue-only listings. Production countries are supplied for 801; 1,633 remain unknown. Year/runtime, synopsis and poster are available for all listings; directors for 2,422. Metadata may age independently of catalogue availability.
