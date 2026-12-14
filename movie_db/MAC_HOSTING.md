# Frame hosting after the Mac migration

The public site at https://kinolantern.com (formerly movies.painterreference.com) now serves its catalogue,
accounts, search and playback through the Intel Mac at 192.168.1.62. The subtitle
supervisor also runs on the Mac. Movies remain on the Synology NAS.

BitTorrent, its credentials, download review and automatic file organization remain
on Windows. The existing Windows Frame service must remain available for these
controls. A separate publisher reads completed jobs and sends verified movie
metadata and NAS-relative filenames to the Mac; it does not move or download films.
It retries failed publications and starts at Windows sign-in. Its private ledger is
`data/mac-migration/download-publication-status.json`.

The Windows Frame server on port 4318 starts at Windows sign-in through
`scripts/start-downloads-server.vbs` (Run entry "Frame downloads server"), which runs
`scripts/windows-downloads-supervisor.cjs`. It checks every 15 seconds and restarts Frame when
nothing answers on 4318; a running but slow server is never stopped. Log:
`output/windows-downloads-supervisor.log`.

## Startup and storage

The Mac application is `/Users/dpitel/FrameTrial-20261124/app`. Its private portable
Node runtime is under the sibling `runtime` directory. Intel ONNX uses version
1.20.1 on the Mac; do not replace it with a package lacking Intel macOS binaries.

User LaunchAgents start catalogue, playback, the private gateway, subtitle
supervision, and a NAS remount helper after dpitel signs in. Keep the Mac powered,
awake, connected to the network and signed in. FileVault pre-login is not bypassed.
The remount helper uses the user's saved NAS login; if macOS requests credentials
after reboot, enter them privately in Finder. The mounts are `/Volumes/family share`
and `/Volumes/docker`. Broad remote-user full disk access is not required and was
revoked before final service checks.

## Public routing and access

Closed-lid hosting was physically verified using Amphetamine 5.3.2: macOS reported
the lid closed, the session active and closed-display mode enabled, while public
HTTPS remained available. The `org.frame.closed-lid` user LaunchAgent starts the
helper after sign-in on external power. Keep the charger connected and the account
signed in. This does not bypass FileVault or provide unattended startup before
login. The separate administrator power-settings command was not applied; existing
AC system sleep remains disabled.

Lightsail continues to provide HTTPS and the existing monthly streaming traffic
guard. Mac private tunnel ports are 14328 (catalogue) and 14329 (playback).
Windows ports 14318/14319 are retained. Owner-only `/downloads` and `/api/downloads`
requests go to Windows only after the Mac verifies the owner's Frame session.
Cross-origin mutations are denied. BitTorrent credential configuration remains
available only directly on Windows. No NAS/router port forwarding was added.

## Validation and rollback

Final checks passed: 11 public HTTPS authentication, search and real video-segment
checks; 17 focused admin, Synology and download tests. Exact Casablanca dialogue
ranked Casablanca first. The subtitle supervisor resumed with the existing queue,
and its first eight tracks were published. Initial search-cache publication briefly
returned an updating response; the public search check passed after publication.

Private migration state and gateway configuration backups are under
`data/mac-migration`. The original gateway routes are also backed up on Lightsail.
The cutover script restores the Windows route if its own health check fails.
After users have changed their data on the Mac, a later rollback must synchronize
the latest Mac accounts, watchlists, categories and streaming grants first; do not
blindly replace them with the older Windows catalogue. Do not run two subtitle
supervisors. Future deployments and provider refreshes must target the Mac's live
catalogue and index.
