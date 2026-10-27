# Providers to investigate

Additional Israeli and Portuguese candidates researched October 27, 2026: IZZY, Israel Film Center Stream, Israel Film Archive, Filmin Portugal, RTP Play and Cinemateca Digital / Portal Félix. IZZY was subsequently selected and implemented: 433 film entries imported, including one multipart work; no production countries were inferred. See `IZZY_RESEARCH.md`. Filmin Portugal is next suggested, not implemented. See `ISRAEL_PORTUGAL_CANDIDATES.md` for sources and access/subtitle limitations.

Filmin Portugal subsequently investigated: browser catalogue advertises 2,026 films and 408 shorts, and three detailed metadata samples passed validation. These are not fully reconciled inventories. Browser access works, but direct collection returns 403; discovery and details currently require browser snapshots. No adapter or SQLite import yet. See `FILMIN_RESEARCH.md` for the implementation plan and regional restrictions.

Saved October 27, 2026. User requested retaining this shortlist of streaming services similar to Klassiki. These are research candidates, not approved imports or verified integrations. Continue one provider at a time.

| Provider | Website | Focus |
| --- | --- | --- |
| Criterion Channel | https://www.criterionchannel.com/ | Classic and contemporary world cinema, retrospectives, interviews |
| MUBI | https://mubi.com/ | Curated international and auteur cinema; country-specific catalogues |
| Kino Film Collection | https://kinofilmcollection.com/ | International independent films, documentaries, restored classics |
| BFI Player (UK) — deferred | https://player.bfi.org.uk/ | Omit for now at the user's request |
| BFI Player Classics (US) — imported | https://www.bfiplayerclassics.com/ | 232 entries imported; a separate provider from UK BFI Player |
| DAFilms Americas — imported | https://americas.dafilms.com/ | 2,629 catalogue entries imported; country-specific playback remains unverified |
| 35mm.online — imported | https://35mm.online/en/ | 920 movies imported from 921 catalogue entries; one series container excluded |

Criterion Channel implemented October 27, 2026: 3,041 catalogue entries imported, including 3,031 with detailed metadata and 10 explicitly marked catalogue-only. See `CRITERION_RESEARCH.md` for coverage, verification, and remaining regional research. 35mm.online remains a candidate for a tighter Eastern European focus.

Kino Film Collection implemented October 27, 2026: normal browser discovery verified all ten catalogue pages, and 554 films were enriched and imported. Refreshing discovery requires a browser snapshot; direct marketing requests remain blocked and API pagination requires authentication. See `KINO_RESEARCH.md` and `providers/kino/README.md`.

MUBI implemented October 27, 2026: US Browse snapshot reconciles 558 source entries, with 549 standalone films imported and nine series/episodes excluded. 538 live US subscription offers are recorded; eleven films are marked upcoming. Other countries remain untested. See `MUBI_RESEARCH.md` and `providers/mubi/README.md`.

Before implementation, verify current catalogue access, coverage, and regional availability. No collector feasibility has yet been established for these candidates.

BFI Player checked October 27, 2026. Its public search source and pagination work without login. Live-window filtered index counts: 524 subscription, 1,814 rental, 8,217 free records (not necessarily feature films). Recommend subscription first. UK site only; BFI Player Classics is a separate uninvestigated service. See `BFI_RESEARCH.md`. No BFI records imported.

User subsequently deferred the UK BFI Player service. Do not implement/import it unless asked again. BFI Player Classics (US) investigated separately; public metadata access works, but full catalogue enumeration and the current free/subscription access model remain unverified. See `BFI_CLASSICS_RESEARCH.md`.

Subsequent BFI Player Classics implementation imported 232 unique entries from 34 collections, including nested collections. The current database has verified production-country values for 175 and `unknown` for 57. Playback regions/access model remain unverified; this is separate from production-country metadata.

DAFilms Americas implemented October 27, 2026: all 132 catalogue pages reconciled to 2,629 unique entries, exported with public details and imported into SQLite. Countries are known for 2,620 entries; nine remain `unknown`. Labelled HTML avoids malformed JSON-LD and upload-date confusion. Territory and account registration affect access, so no country-specific availability offers were inferred. See `DAFILMS_RESEARCH.md` and `providers/dafilms/README.md`.

35mm.online implemented October 27, 2026: all 21 live listing pages across features (359), documentaries (361) and animation (201) reconciled to 921 source entries. Full detail export imported 920 movies and explicitly excluded one series container. Seven production countries remain unknown. Regional offers remain unverified. Audio/licensing/newsreel/children's/theatre sections are outside the initial scope. See `35MM_RESEARCH.md` and `providers/35mm/README.md`.
