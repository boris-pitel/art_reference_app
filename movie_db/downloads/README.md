# Automatic download importing

The main Downloads queue shows unfinished downloads and items needing review. Completed imports are kept under collapsed **Imported history (N)** with links to their Frame entries; retaining these checkpoints avoids treating old imports as new downloads. Expand history when needed. This does not keep the torrent job seeding or duplicate movie files.

Unfinished jobs show BitTorrent's transfer state: downloading, waiting for data,
paused, stopped, checking, or error. A successful full client snapshot hides old
unfinished jobs that are no longer in BitTorrent, while retaining their checkpoints
and files. Jobs with files already staged for import or review remain visible;
client connection failures never count as evidence that a job was removed.

Owner review: the main library shows **Downloads · N to review** and a notice when an uncertain completed download needs identification. Select **Review download**, type its English or original film title (year optional), then choose **Import this film** from the title/year/plot results. Multi-video downloads also ask for the main video file. Frame then organizes and registers the film automatically. Active review form edits are preserved during polling. Other downloads keep running while a stopped completed download waits for review. Refresh Frame after loading updated static UI files; no server restart is required for these interface changes.

Open **Downloads** in Frame. Setup credentials can only be submitted by the owner from the loopback URL `http://127.0.0.1:4318/downloads`. BitTorrent Classic must have its Web UI enabled, Guest disabled, port 8080, and access restricted to `127.0.0.1`. Its normal password + cookie/token authentication remains enabled. Credentials are stored only in ignored `data/download-automation.json`, never returned by the API or logged.

New downloads go to `\\192.168.1.14\family share\movies\_Incoming` (`M:\movies\_Incoming`). On connection, Frame sets BitTorrent's new-download default when the client exposes the documented settings through `getsettings`. Existing jobs elsewhere are not adopted, stopped or moved.

An isolated worker polls every five seconds while Frame runs. Completion requires client progress 1000/1000, zero remaining bytes, no checking/error status, and matching downloaded-byte counters for every selected file. The worker stops the completed client job and rechecks that it is stopped before moving anything. It does not attempt to prevent piece uploads during downloading, and stopping after completion is subject to the polling interval.

Unambiguous exact title/year movie matches are verified against TMDB; otherwise the owner selects the movie and its main video file in Downloads. Multi-video packages require review. The importer moves the selected torrent files, including subtitle/audio sidecars and DVD structures, to `movies\Director\Title (Year)`. Existing editions are preserved; a torrent-hash suffix distinguishes a collision. Programs in a package are refused. Lexical traversal, alternate data streams, junction escapes, wrong byte counts and destination collisions fail closed.

Movie metadata reuses a verified existing work when possible. New entries are normal Frame films. Synology availability is attached after the moves verify, and selected plots are incrementally indexed so I-search / Story and plot similarity are usable. Theme-pilot profiles and subtitle indexing are separate workflows.

Each import is checkpointed in `data/downloads.sqlite`. An interrupted move verifies destination ownership and file sizes before resuming. Transient failures retry with backoff; one failed job does not stop others. The worker restarts after failure and starts again when Frame starts. It is not a separate Windows startup service. Pause stops future cycles, not an already running file move.

After successful registration and indexing, the **stopped client job** is removed using `action=remove`; `removedata` is never called. All movie files are retained. This avoids leaving a stopped job pointing at the old Incoming location or restarting seeding accidentally. The source files are not copied; moves stay within the same NAS share. Empty source directories may remain. Unselected torrent files are not imported.

API implementation follows [BitTorrent Web UI API](https://github.com/bittorrent/webui/wiki/Web-UI-API). It uses full status snapshots rather than assuming a file's physical size proves completion. A client which does not supply its save path cannot be handled automatically and must be investigated before importing.

Validation: `node --test test/downloads.test.js test/server.test.js test/synology.test.js test/update-movie-index.test.js`.
