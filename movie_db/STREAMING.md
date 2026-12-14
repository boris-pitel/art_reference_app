# Frame playback: LAN first, ready for internet access

Owner direction, November 18, 2026: viewers should sign in to Frame once, not
register with Jellyfin. Design the LAN implementation so later internet access
does not require new accounts, new movie links or a replacement player.

## Current behavior

Updated November 18: Frame's Watch in browser link now uses its embedded
`/watch/<file-id>` player, a separate loopback playback service and a restricted
internal Jellyfin identity. Actual Chromium playback and seeking were tested.
Update 2026-12-14: separate streaming grants were replaced by membership levels
(core/membership.js). General members never see the home library; Family & friends
and Admin can stream it. Grant wording below is historical.

The owner can grant/revoke streaming access for verified Frame accounts; other
registrants have no default library access. Jellyfin remote access remains off.
The Lightsail gateway, private SSH transport, restart recovery and traffic guard
are installed. Public HTTPS/DNS cutover was approved and applied; internet movie
streaming through the old Cloudflare route is blocked. See `deploy/gateway/README.md` for
verified state, remaining acceptance checks and rollback details. The sections
below also describe target behavior beyond the initial tested implementation.

## User experience and stable identifiers

The stable user-facing page should be `/watch/<synology-file-id>` within Frame.
It opens an embedded player after checking the Frame account and its permission
to stream this library. Movie cards link to this page, not a NAS IP or a Jellyfin
item URL. Keep movie details, search, categories and watchlists in Frame.

Use the existing registered Synology file ID to select an edition. Resolve it
server-side to a Jellyfin item/media source by exact normalized path; refresh after
rescans. Do not rely on Jellyfin's guessed title or a permanent item ID. The
current path matcher is reusable. A missing or ambiguous copy must not fall back
to a different film. Match DVD folder editions separately from single-file media.

Keep these server configuration concerns separate:

- Internal Jellyfin address and credential (currently NAS LAN port 8096).
- Browser-facing media origin (LAN gateway initially; HTTPS media hostname later).
- Playback limits: simultaneous sessions, bandwidth ceiling and transcode policy.

Never return internal addresses, raw filesystem paths, or Jellyfin credentials as
part of the new player API. Existing direct Jellyfin links remain a temporary
fallback while the new flow is developed.

## Authentication and authorization

Open Frame registration is not permission to stream the private NAS library.
Maintain a separate owner-controlled streaming grant for each verified Frame
account. The initial policy is deny unless granted; the owner is permitted.
Viewers manage no Jellyfin accounts and receive no administrator credentials.

For each playback start, authorize the current Frame session, account grant and
registered file. Issue an expiring playback session scoped to that account, file
and media source. Apply authorization to manifests, segments, byte-range reads,
audio tracks and subtitles, not merely the player page. Define revocation and
expiry behavior for active sessions and prevent indefinite access through copied
links. A client-provided URL, NAS path or arbitrary Jellyfin endpoint must never
be accepted as a stream destination.

The existing broad API key stays server-side for catalogue lookup. The streaming
gateway should use a dedicated internal playback identity with minimum necessary
library access, rather than exposing a general-purpose administrative proxy.
Credential creation and any wider access changes require review at deployment.

Do not forward the Frame login cookie to Jellyfin. Do not expose an unrestricted
Jellyfin reverse proxy under the Frame login. External media-origin authorization
needs a short-lived playback grant; a Frame cookie alone will not authenticate a
different hostname. Restrict CORS to the configured Frame origin. Keep credentials
and playback bearer grants out of logs. Use HTTPS in the internet deployment.

## Video delivery

Let Jellyfin handle probing, compatible playback streams, audio/subtitle choices
and transcoding. Let the gateway handle Frame authorization, edition scoping and
transport. Do not rebuild a video converter in Frame.

The player must support direct playback with byte ranges and HLS for incompatible
formats. Proxy/rewrite only approved manifest and segment routes, preserving
range/status/content headers, streaming backpressure and client-disconnect
cancellation. Never buffer a whole film in Frame memory. Stop Jellyfin transcode
sessions when playback ends or expires. Seek and reconnect must retain the same
authorization boundaries. Keep video handling in a separate service/process so
catalogue cold loads and subtitle embedding do not stall active playback.

Browser differences, particularly Safari on Mac/iPhone and image subtitles/DVD
sources, need real-device tests. Choose conservative transcode defaults after
checking DS720+ memory and GPU access. Hardware acceleration is not configured.

## Internet topology

Browser -> Frame login/watch page

Browser -> authenticated HTTPS media gateway -> private Jellyfin -> NAS movies

The gateway can move from the LAN host to a small internet server later, connected
privately back to home using a server-to-server VPN. Viewers need only a browser.
That option requires measuring home upload bandwidth and evaluating relay traffic
costs before selecting or purchasing hosting. Direct home HTTPS delivery is an
alternative if the ISP/router permits it; it needs its own reviewed network setup.

Keep DSM administration, SMB and Jellyfin administration private. Do not expose
NAS ports simply to avoid the second login. Do not turn on router forwarding,
automatic UPnP mapping, public DNS routes or Jellyfin remote access during LAN
development. Local-only playback can be verified before selecting the WAN route.

Frame's current Cloudflare Tunnel can continue carrying the website. Do not route
movie streams through its ordinary public-hostname/CDN path by default: published
Cloudflare guidance requires an appropriate paid service for video/large files
on Free/Pro/Business plans. The exact delivery service, cost and account terms need
confirmation before internet deployment. Cloudflare DNS alone is distinct from
proxying video traffic through the CDN.

## Implementation sequence and acceptance checks

1. Add persistent streaming grants tied to Frame's verified account identity and
   owner controls; test signed-out users, ordinary registrants and revoked viewers.
2. Add the authenticated playback-session gateway and stable Frame watch page.
   Start with one known single-file film; use the same authorization contract
   intended for the later media hostname.
3. Exercise direct playback and HLS, seeking, pause/resume, track selection,
   disconnect cleanup and session expiry. Reject arbitrary upstream URLs, path
   traversal, unregistered files, cross-account sessions and leaked credentials.
4. Test on the owner's Mac and iPhone on LAN; test DVD/AVI/MKV/M4V editions and
   concurrent playback while the subtitle importer runs. Keep the existing player
   fallback until the supported editions work reliably.
5. Measure upload capacity and typical streaming bitrates. Select an HTTPS media
   route, then configure public access as a separate reviewed deployment.
6. Test from a genuinely external connection, including a viewer with no direct
   NAS access. Verify that changing media origin requires configuration changes
   only: account, Frame watch URL, movie identity and player behavior stay stable.

## References checked November 18, 2026

- Jellyfin networking: https://jellyfin.org/docs/general/networking/
- Jellyfin reverse proxy considerations:
  https://jellyfin.org/docs/general/post-install/networking/reverse-proxy/
- Cloudflare Tunnel routing and video restrictions:
  https://developers.cloudflare.com/tunnel/concepts/routing/
- Cloudflare application-service terms:
  https://www.cloudflare.com/service-specific-terms-application-services/
