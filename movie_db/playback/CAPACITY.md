# Streaming capacity checks

Run from movie_db on the server that can reach its configured Jellyfin instance:

`node scripts/benchmark-stream-capacity.js --file ID --subtitle INDEX --streams 1 --seconds 120 --start 1800`

For a conversion workload, add `--force-video-encode`. Repeat with `--streams 2` only when the single-stream run passes and the library is quiet. The tool limits concurrency to three and each requested sample to 180 seconds. It creates temporary loopback-only playback services; it does not restart production or change playback settings. Each test uses unique devices and stops its own sessions and encoders.

Reports go to ignored output/stream-capacity-TIMESTAMP.json. A headroom of 2 means the sampled media arrived in half its playback duration. The report includes segment counts, bytes, errors, p95 and maximum delivery times, and late segments. The conservative pass threshold is 1.25 times real time for every client. This is a sample, not a guarantee for every movie, device or internet connection.

These tests include the NAS and local playback relay. They do not cover the public HTTPS gateway, a viewer's Wi-Fi, the browser/GPU decoder, or audiovisual quality. Measure those separately. Compare direct NAS playback with a copy stored on the viewer's computer when isolating source, network and decoding problems. Cached file reads must not be used to infer physical network throughput.
