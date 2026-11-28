# Frame backlog

## Frame login for NAS playback, prepared for internet access

- Requested November 18, 2026: remove the viewer's separate Jellyfin registration
  and design LAN playback so the later internet transition is a configuration and
  deployment change.
- Architecture recorded in [STREAMING.md](STREAMING.md). Not implemented yet.
- Next implementation: owner-controlled streaming grants, authenticated playback
  sessions and an embedded Frame watch page with server-side Jellyfin access.
- Keep stable Frame watch URLs and configure internal NAS and external media
  addresses separately. Choose the WAN video route after upload/bandwidth checks;
  do not assume the existing ordinary Cloudflare Tunnel can carry movie streams.

## Movie ratings alongside metadata

- Requested by the owner on November 13, 2026 for a future development batch.
- Status: implemented November 14, 2026 with TMDB community ratings; see [implementation notes](enrichment/RATINGS.md).
- Display the movie rating alongside the other movie metadata, identifying its source and showing the vote count when available.
- Source: TMDB, using existing verified identifiers and cached API responses. IMDb is not included in this implementation.
- Show missing ratings honestly rather than estimating them.
- Scope is metadata display. Rating filters, rating-based sorting, and changes to similarity ranking were not requested.
- Confirm source reuse requirements and match records using verified movie identifiers during implementation.
