# Automatic DVD preparation

When enabled in private playback.json, Frame checks a registered VIDEO_TS DVD before its first playback. It reads IFO program chains and physical subtitle IDs, then probes VOB parts with a locally installed ffprobe. Inspections are cached by file sizes, timestamps, IFO contents and stream metadata under data/dvd-preparation.

Private configuration: dvdPreparation.enabled, dvdPreparation.cacheRoot (Jellyfin cache/concat share), dvdPreparation.probePath (trusted ffprobe executable). The media root defaults to the configured Synology movie share. No external AI is used.

Windows runs public playback as SYSTEM, which has no NAS share session. The private preparation worker therefore runs as Boris with a limited interactive Scheduled Task named Frame DVD Preparation. It starts at sign-in, stores no Windows password, and listens only on loopback port 4321. A random private workerToken authenticates requests from playback; registered paths are resolved again from the catalogue database. Neither this token nor NAS paths are returned to viewers. Start-ScheduledTask can restart the helper; the task retries unexpected failures three times. NAS preparation requires Boris's Windows session to be signed in.

Frame writes only generated concat manifests in the approved cache folder. It backs up replaced manifests locally and never rewrites original video or IFO files. Incomplete or ambiguous titles, multiple angles, extra streams and duration mismatches require review. Existing playback instructions remain intact when inspection fails. Reported Jellyfin library runtimes may still need a metadata refresh separately.

The player shows preparation progress while first-time inspection runs. Failures are retained for five minutes to prevent repeated expensive probes during polling. The owner can inspect results and retry under Administration → DVD preparation. Unidentified languages remain unidentified.
