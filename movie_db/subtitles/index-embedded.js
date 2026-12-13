import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { embed } from '../isearch/model.js';
import { parseSubtitles, subtitleMeetsCoverage } from './parse.js';
import { saveSubtitleTrack } from './store.js';

const entries = JSON.parse(readFileSync(0, 'utf8'));
const catalogue = new DatabaseSync('data/movies.sqlite', { readOnly: true });
const index = new DatabaseSync('data/isearch.sqlite');
try {
  const lookup = catalogue.prepare(`SELECT m.id, m.title, m.year FROM synology_files s
    JOIN movies m ON m.id = s.movie_id WHERE s.id = ? AND m.id = ?`);
  const tracks = entries.map(({ movieId, fileId, streamIndex, duration, srt, intertitles = false }) => {
    const movie = lookup.get(fileId, movieId);
    if (!movie || !Number.isSafeInteger(streamIndex) || streamIndex < 0) {
      throw new Error('Expected a stream from a registered Synology film');
    }
    const cues = parseSubtitles(srt);
    // A reviewed intertitle track can be sparse, but must span the edition.
    const lastCue = cues.at(-1).endMs / 1000;
    const coversEdition = Number.isFinite(duration) && duration > 0 && lastCue <= duration + 2;
    const intertitleCoverage = intertitles === true && cues.length >= 10 &&
      cues[0].startMs / 1000 <= duration * 0.15 && lastCue >= duration * 0.85 &&
      cues.some(cue => cue.startMs / 1000 >= duration / 3 && cue.startMs / 1000 < duration * 2 / 3);
    if (!coversEdition || (!subtitleMeetsCoverage(cues, duration) && !intertitleCoverage)) {
      throw new Error('Subtitle coverage is insufficient for ' + movie.title);
    }
    return { movie, cues, track: {
      key: `synology:${fileId}:${streamIndex}`, language: 'en', quality: 'human',
      sourceUrl: `https://movies.painterreference.com/?movie=${movieId}`,
    } };
  });
  index.exec('PRAGMA busy_timeout=10000');
  for (const { movie, track, cues } of tracks) {
    const result = await saveSubtitleTrack(index, [movie], track, cues, embed);
    console.log(JSON.stringify({ movieId: movie.id, title: movie.title, cues: cues.length, ...result }));
  }
} finally {
  index.close();
  catalogue.close();
}
