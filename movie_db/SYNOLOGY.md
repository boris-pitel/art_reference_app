# Synology movies in Frame

November 17 browser streaming: Jellyfin 12.4 runs on the NAS at
`http://192.168.1.14:8096`, with the movies mount read-only and remote access disabled.
Frame's Synology cards show **Watch in browser** for editions whose exact file path
matches Jellyfin. The link opens that movie's Jellyfin detail page in a new tab;
the viewer signs in to Jellyfin and presses Play. This works on the home network
without a VLC helper. It does not sign a Frame user into Jellyfin or grant them NAS
access. Windows VLC and copy-path options remain available.

The approved `Frame movie links` API key lives only in ignored `data/jellyfin.json`.
Server-side `core/jellyfin.js` makes authenticated read requests, caches the library
for one minute and returns token-free detail links only for registered Synology
copies of the requested movie. It never matches by title, and ambiguous path matches
are withheld. NAS failures leave the normal movie details usable. Newly imported
copies acquire links after Jellyfin scans them and the one-minute cache expires.
Do not publish the private config or put API credentials into browser URLs.
The initial live matching check found all 44 registered files. Mac/Safari and DVD
playback still require device/format-specific testing.

November 16 Windows playback: Synology copies show **Play in VLC** on Windows, alongside Copy file path. Run `scripts/install-vlc-link.ps1` once on each Windows PC with this checkout and VLC installed. This registers `frame-vlc://play/<synology-file-id>` for the current Windows user and generates a hidden script host wrapper. The browser may ask permission to open the external app. `scripts/play-vlc.js` resolves only a numeric registered file ID from the local catalog, checks NAS confinement and availability, and launches VLC without a shell, reusing its instance and immediately playing the selected item. DVD copies use the DVD input. Other devices retain the copy-path/Infuse workflow. No public server playback endpoint or remote launch of the host PC is added. Local launch errors are recorded in `output/vlc-launch.log`. Six playback/Synology tests pass; actual Windows protocol dispatch opened The Possessed HD in VLC.

November 15 organization: existing completed downloads now live under director/title-year folders. Nineteen items represent eighteen films, with two editions of A Love in Germany kept separately. The seven Fellini additions have normal catalog metadata and indexed plots. The unfinished Possessed remains in its original download location. See `data/synology-organization-2026-11-15.json` for the complete old/new path journal and `scripts/organize-existing-synology.js` for the reviewed batch. Historical paths in the earlier Wajda import script are superseded by this journal.

The shared folder is `\\192.168.1.14\family share\movies`. Frame stores references to videos, not additional copies of the videos. The Windows account running Frame needs access to this share; credentials are managed by Windows and are never stored in Frame.

Open an existing movie's details and expand **Add a Synology copy** under **Ways to watch**. Enter the filename (including its extension), or a relative path such as `Director\Film (1981).mkv`. Only the catalogue owner's verified account can add or remove references. A file must exist, be a non-empty video, and resolve inside this folder. The NAS check times out after 10 seconds. Adding the same file again refreshes verification without duplicating it. Another movie cannot claim the same path.

Synology appears beside streaming providers on the movie's normal entry and in the provider filter. Verified alternate entries for the same work share its Synology files. There is no separate library screen and no new movie entry is created when attaching a file.

**Copy file path** provides the Windows path for File Explorer / VLC. Apple TV playback remains in Infuse, using `family share → movies`. Browsers cannot reliably launch an SMB path, so Frame does not present a misleading browser Play button. Home-network access is required. Frame does not expose NAS file contents through the public website.

File availability reflects the last successful verification; it is not a continuous online check. Re-adding a filename rechecks it. **Remove from Frame** removes only the database reference and never deletes the video. Renamed/moved files must be attached again. Automatic folder scans and metadata creation for titles absent from Frame are not implemented.

November 15: the reviewed Wajda batch adds ten new normal movie entries from verified TMDB title/year/director matches, then attaches the completed NAS downloads. Script: `scripts/import-wajda-synology.js` (metadata verification/plan only; `--apply` applies). Applying also incrementally indexes these movies' plots for I-search and Story and plot similarity, using the existing local model; subtitle indexing remains separate. Repeated runs reuse verified identities and unchanged embeddings. The unfinished Possessed downloads are deliberately excluded. DVD copies are registered using `Film\VIDEO_TS\VIDEO_TS.IFO`; Frame displays the containing DVD folder rather than individual VOB segments. The A Love in Germany copy carries the release listing's shortened-edition warning. Generic automatic folder scanning remains unimplemented.

For command-line attachment to a known movie ID:

```powershell
node scripts/add-synology-file.js 3961 "Les fruits de la passion.mkv"
```

Tests: `node --test test/synology.test.js test/server.test.js test/browse.test.js test/provider-selection.test.js`.
