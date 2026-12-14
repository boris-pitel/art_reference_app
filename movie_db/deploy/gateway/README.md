# Frame Lightsail gateway — deployment record, November 18, 2026

## Installed and verified

- Lightsail `frame-gateway`, Ubuntu 24.04 LTS, Virginia `us-east-1a`.
- General-purpose dual-stack $12/month base plan: 2 GB RAM, 2 vCPU,
  60 GB disk, 3 TB combined inbound/outbound transfer. Tax and overage extra.
- Attached static IPv4 `52.3.81.186`, resource `frame-gateway-ip`.
  No extra static-IP fee while attached; an unattached address may incur charges.
- OS security updates installed. Nginx and vnStat installed.
- UFW default incoming deny; permits 22, 80, 443 on the host. AWS Lightsail's
  external firewall permits 22/80 and the approved HTTPS 443 for IPv4.
- SSH passwords and root login disabled; existing Ubuntu key administration kept.
- Separate `frametunnel` account: no shell/TTY/agent forwarding, remote forwarding
  only, keys restricted to listeners `127.0.0.1:14318` and `127.0.0.1:14319`.
- Windows Task Scheduler `Frame Private Gateway` runs as SYSTEM at startup.
  Node supervisor automatically restarts playback and SSH after failure.
  Confirmed running under SYSTEM and private tunnel reconnected to the static IP.
- Frame web server restarted from 64264 to **15492** with embedded player links.
  Subtitle supervisor/importer was not stopped or restarted.

## Private topology

Gateway Nginx `127.0.0.1:8080` -> SSH remote forward 14318 -> laptop Frame 4318.

Gateway media Nginx `127.0.0.1:8081` -> remote forward 14319 -> laptop playback 4319
-> private NAS Jellyfin 8096. Both home services bind loopback only.

No home router ports, DSM, SMB, or Jellyfin administration were made public.
The gateway now serves the public website over HTTPS, with DNS-only A
`movies.painterreference.com` -> `52.3.81.186`. The old Cloudflare tunnel remains
installed as rollback. Playback over that old route is explicitly blocked by the
playback service when Cloudflare's `cf-ray` header is present.

## Playback

`playback/service.js` is independent of Frame's catalogue/search event loop.
`/watch/<synology-file-id>` is the stable watch page. Exact registered path matching
selects Jellyfin editions. Native direct playback is used for compatible files;
otherwise Jellyfin generates HLS, played with Safari native HLS or bundled hls.js.
Text subtitle tracks are supported. Audio-track selection and broad DVD/AVI/M4V
compatibility need further testing. Hardware acceleration is not configured.

Internal Jellyfin account `Frame playback` is non-admin, hidden, limited to the
Movies library, with playback/remux/transcode enabled and deletion, downloading,
remote login, public sharing, collection/subtitle administration disabled. Its
credential is stored only in ignored `data/playback.json` with owner/SYSTEM/admin
ACLs. Do not print this file or its token. No viewers need Jellyfin accounts.

Every media request checks a live Frame account session AND a streaming grant.
Owner access is implicit. Everyone else is denied until the owner enables their
verified account using the watch page's access controls. Grants are kept in
`data/playback-grants.sqlite`; revocation aborts active connections. Stream session
IDs are scoped to the Frame session, expire after six hours, and idle sessions are
cleaned up. Opaque resource IDs map server-side only to the selected item's URLs;
NAS addresses, filesystem paths and Jellyfin tokens are not returned by player APIs.

## Traffic protection

`frame-quota.timer` checks vnStat's durable monthly RX+TX counters every 10 seconds.
vnStat saves every minute. The monitor reserves 50 GB for uncounted setup traffic
and counting differences, warns in journal/state at 80%, stops streaming at 90%
of a conservative decimal 3 TB allowance, and resumes in the next UTC month.

Cutoff stops a separate Nginx media process, terminating active video connections;
the main Frame website remains running. Missing/stale counters pause streaming.
State: `/var/lib/frame-gateway/quota.json`; logs: `journalctl -u frame-quota`.
This is an operational safeguard, NOT an exact AWS billing cap. Normal web/SSH,
updates, scans, other AWS services and tax can still generate charges.

## Validation completed

- 15 focused Node tests passed: playback authorization and grants/revocation,
  cross-account/session isolation, expired authentication, manifest rewriting,
  credentials absent from player responses, untrusted upstream rejection,
  stream range/status headers, existing accounts and Synology regressions.
- Four quota tests passed on Linux: RX+TX, reserve/warning, month rollover,
  stale/missing data fail-closed behavior.
- Actual The Ashes HLS master manifest fetched through the restricted account.
- Actual embedded Chromium playback: 1024x432, readyState 4, playing true;
  seeking and pausing exercised. No Jellyfin sign-in.
- Lightsail-to-home tunnel verified with HTTP 200 for auth/session and HTTP 401
  for signed-out catalogue access. Automatic SYSTEM task connection verified.

## Public cutover approved and applied

The owner explicitly approved the public HTTPS/certificate/DNS switch. Cloudflare
DNS now has **only** `movies.painterreference.com` changed to DNS-only A
`52.3.81.186`. Old rollback target:
`cb6f0519-c48d-46ae-8013-74fe1e07ffa0.cfargotunnel.com`, proxied, TTL Auto.
Painter Reference's root/www/mail records must remain unchanged.

Certbot installed; Let's Encrypt certificate issued (expires February 16, 2027).
Certificate/key live only under `/etc/letsencrypt/live/movies.painterreference.com/`.
Certbot renewal timer enabled with Nginx deploy hook. No email address supplied to
certificate issuer. `public-https.conf` installed and `nginx -t` passed. HTTP
redirects to HTTPS except certificate-validation files. No TLS bypass was used.
Certbot simulated renewal with deploy hook completed successfully. The hook's
successful `nginx -t` message appears under Certbot's "error output" heading only
because Nginx writes it to stderr; renewal and Nginx reload succeeded.
Public DNS and trusted HTTPS verified both on Lightsail and from the Windows
computer: login 200, signed-out catalogue 401, signed-out watch page 303 to login.
Browser also shows the Frame login page at the public HTTPS watch URL.

Owner signed in successfully through the public Lightsail route. Actual HTTPS
embedded playback of The Ashes verified in Chromium: playing true, readyState 4,
1024x432, currentTime advanced. Seeking exercised and the movie left paused.
No separate Jellyfin login was requested. Screenshot proof:
`output/frame-public-playback.png`, `output/frame-public-playback-verified.png`.
Still verify Safari/Mac/iPhone, additional formats/audio controls, and projected traffic.
Automatic review rejected a test that would stop live media/quota services because
it could interrupt playback; that test was NOT executed. Four non-disruptive quota
tests passed; do not claim a live cutoff transport test was completed.

## Main address: kinolantern.com (December 14, 2026)

`kinolantern.com` and `www` (DNS at Namecheap, A records to `52.3.81.186`) serve the site, now named Kino Lantern.
`kinolantern.conf` is the live site file, `public-https.conf` forwards `movies.painterreference.com` to it, and
`frame-downloads-map.conf` allows Downloads changes from the new address only. Keep the old DNS record and certificate
so old links work. The configuration from before the switch is on the gateway in `/etc/frame-gateway/pre-main-kinolantern`.
The public address is also set as `publicOrigin` in the Mac's `data/frame-auth.json` and `data/playback.json`.
