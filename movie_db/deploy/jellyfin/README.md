# Frame Jellyfin installation preparation

Status (November 17, 2026): Container Manager 24.0.2-1606 installed through DSM
Package Center. The official `jellyfin/jellyfin:latest` image was downloaded
(1.60 GB, image created October 26, 2026). Container `frame-jellyfin` was created
and the setup wizard is reachable at http://192.168.1.14:8096.

The server name is `Frame Movies`. The owner created the administrator account
privately. The setup wizard has been completed. Movies library `/media/movies`
is configured with English metadata and United States region; real-time monitoring
is enabled. Chapter/trickplay generation and artwork/NFO/subtitle writes into the
media folders are disabled. The initial library scan was started by the wizard.
Remote connections were disabled in the setup wizard.

The owner signed in privately. Browser playback of The Ashes (1965) was verified:
HTML video currentTime advanced to 9.6 seconds, readyState 4, 1024x432 video,
paused false, no video error. Playback was then paused and exited.

Dashboard at approximately 9:50 p.m. EST reported 44 movies discovered and the
initial library scan at 63%. The count is provisional, not a completeness audit.
Proof: `movie_db/output/jellyfin-dashboard-2026-11-17.png`.

The initial scan completed with 44 movie entries. All 44 Synology file records in
Frame matched Jellyfin by exact path (including DVD folders and Unicode names).

Frame integration was deployed November 17: server PID 64264 replaced 60488 via
the guarded one-use `scripts/restart-frame-jellyfin.ps1`. An approved named API key
is stored in ignored `data/jellyfin.json`, protected by a per-user/SYSTEM Windows
ACL, and never appears in browser links. Only GET requests are made to Jellyfin.
The Frame owner approved creation of `Frame movie links` at action time.

Live browser test: The Ashes in Frame showed Watch in browser; clicking it opened
the correct Jellyfin item in a new tab. Screenshot:
`movie_db/output/frame-watch-in-browser.png`. Nine adapter/server/Synology tests
passed, followed by five Synology/endpoint tests after adding the authentication
and credential-disclosure regression. Browser playback had already been verified.

Still pending: metadata review, Mac/Safari-specific testing, DVD-folder and other
format playback tests, and hardware transcoding configuration. Public/remote
streaming remains disabled; Frame accounts do not confer Jellyfin access.

Actual GUI deployment settings:

- Auto-restart enabled; bridge network, TCP 8096 mapped to 8096.
- `/docker/frame-jellyfin/config` mounted at `/config`, read/write.
- `/docker/frame-jellyfin/cache` mounted at `/cache`, read/write.
- `/family share/movies` mounted at `/media/movies`, read-only.
- No high-privilege mode, router forwarding, public tunnel or extra share mounts.
- No custom container user or hardware acceleration configured yet.

The paths above are DSM picker paths, not verified absolute `/volumeN` paths.

Official installation instructions:
https://jellyfin.org/docs/general/installation/advanced/synology/

The compose file is a template, not a ready-to-run deployment. It deliberately
requires verified settings rather than guessing the volume path or user ID.

Before deployment:

1. Check DSM version, installed Container Manager/Docker package and available RAM.
2. Verify the NAS-local path corresponding to the SMB share `family share/movies`.
3. Select a stable official Jellyfin image version and a dedicated restricted user.
4. Create separate config/cache directories. Mount only the movies directory as
   read-only; do not grant access to other NAS shares or the Docker socket.
5. Review the concrete container settings before starting it. Initially expose
   only the NAS LAN address on TCP 8096; do not configure router forwarding.
6. Have the owner privately create the Jellyfin administrator credentials.
7. Scan the Movies library and test MKV, AVI, M4V and DVD folder playback,
   audio/subtitle selection, seeking and resume from the Mac browser.

Public streaming and Frame integration are later steps. Frame accounts must not
automatically receive access to this private library. Keep remote access disabled
until an explicit access model and HTTPS connection have been configured.

Movie files were not moved or modified. The GUI deployment has created the
application folders and installed the package/container described above.
