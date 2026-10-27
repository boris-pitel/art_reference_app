# BFI Player Classics (US)

Investigated October 27, 2026, after the user asked to omit UK BFI Player for now. This is a separate provider candidate; no records imported.

- Official site: https://www.bfiplayerclassics.com/. Its homepage identifies the service as BFI Player (US), for viewing in the USA. BFI's UK About page separately directs US visitors here: https://player.bfi.org.uk/about-bfi-player.
- Public homepage, Browse, collection index, Recently Added and a sample video-description page returned HTTP 200 locally without signing in.
- The site uses Vimeo OTT/VHX. Browse's public page data reports **32 sections**, initially four: What we're watching (25 items), Recently Added (49), BFI Restorations (38), Most Popular (27). These are overlapping collection counts, not a complete movie count.
- Collection index: https://www.bfiplayerclassics.com/all-collections. Visible categories include restorations, British humour, modern British classics, directors and archive-themed selections. A complete A–Z inventory was not established in this investigation.
- Public collection pages expose film/video links and numeric item IDs. Example sample: https://www.bfiplayerclassics.com/recently-added/videos/akenfield. Its public description provides a synopsis of Akenfield, including Peter Hall's direction and the use of local non-professional actors. Full structured metadata and main-film runtime coverage need a varied sample.
- Access model is unresolved: homepage calls to action say Watch free and No monthly fee, while headings still refer to a US-only subscription service and Subscribe now. Browse's is_avod field is false. Do not infer free, ad-supported or subscription offers from any one contradictory indicator.
- Public browsing does not prove playback entitlement or title-level US availability. No video playback, signup, payment or private API credentials were used.

## Next step

Investigate the normal browser's catalogue navigation for All Films/A–Z or complete collection enumeration; reconcile stable video IDs across overlapping collections. Verify the current access model with title-level evidence or current official help. Then trial a small metadata export. Reuse the existing VHX parsing patterns where applicable, with a distinct provider ID such as bfi_classics; do not mix with the UK provider.

The UK BFI service remains deferred. Local public-page snapshots are in ignored data/bfi-classics-research/.
