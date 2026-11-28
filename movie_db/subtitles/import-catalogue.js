import {readFile, rename, writeFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createOpenSubtitlesClient, rankSubtitles, readSubtitleCandidate} from './opensubtitles-client.js';
import {parseSubtitles, subtitleMeetsCoverage} from './parse.js';
import {ensureSubtitleSchema, saveSubtitleTrack} from './store.js';
import {embed} from '../isearch/model.js';
import {createRetrieval} from '../isearch/retrieval.js';
import {MODEL_KEY} from '../isearch/core.js';
import {directorKey, directorNames} from '../public/catalogue.js';
import {styles, styleMatcher} from '../public/styles.js';
import {importFailure} from './import-recovery.js';

const folder = resolve('data/subtitles/opensubtitles');
const stagingPath = resolve(folder, 'catalogue-import.sqlite');
const statusPath = resolve(folder, 'catalogue-import-status.json');
const indexPath = resolve('data/isearch.sqlite');
const termsUrl = 'https://opensubtitles.tawk.help/article/terms-of-service';
let requestedFilms = [];
try {
  requestedFilms = JSON.parse(await readFile(resolve(folder, 'priority-films.json'), 'utf8'));
  if (!Array.isArray(requestedFilms) || requestedFilms.some(id => !/^movie:[1-9]\d*$/.test(id))) throw new Error('Invalid priority subtitle film IDs');
} catch (error) { if (error.code !== 'ENOENT') throw error; }
const requestedOrder = new Map(requestedFilms.map((id, order) => [id, order]));
const preferredDirectors = [
  'D. W. Griffith', 'Charlie Chaplin', 'Charles Chaplin', 'Buster Keaton',
  'John Ford', 'Howard Hawks', 'Alfred Hitchcock', 'Orson Welles', 'John Huston',
  'Maya Deren', 'Billy Wilder', 'Chuck Jones', 'Stanley Kubrick', 'John Cassavetes',
  'Francis Ford Coppola', 'Martin Scorsese', 'Steven Spielberg', 'George Lucas',
  'David Lynch', 'Spike Lee', 'Kathryn Bigelow',
];
const directorIdentity = name => directorKey(name).replace(/[^\p{L}\p{N}]/gu, '');
const preferred = new Set(preferredDirectors.map(directorIdentity));
const matchesStyles = styles.map(style => styleMatcher(style.id));
const englishWords = new Set('the and you your he she they with are for have what this that will not from them was were where there when would their it is we can here said of all but i my our'.split(' '));
const alternateEdition = /\b(?:commentary|extended|director.?s cut|workprint|trailer|sample|pal|25fps)\b/i;
const commonRelease = /\b(?:blu[- ]?ray|bdrip|brrip|remux|web[- .]?dl|webrip)\b/i;

const lock = new DatabaseSync(resolve(folder, 'catalogue-import-lock.sqlite'));
try {
  lock.exec('BEGIN IMMEDIATE');
} catch (error) {
  lock.close();
  if (error.code === 'ERR_SQLITE_ERROR' && error.errcode === 5) {
    console.error('The catalogue subtitle importer is already running.');
    process.exit(73);
  }
  throw error;
}
const catalogue = new DatabaseSync(resolve('data/movies.sqlite'), {readOnly: true});
const staging = new DatabaseSync(stagingPath);
const index = new DatabaseSync(indexPath);
index.exec('PRAGMA busy_timeout=10000');
ensureSubtitleSchema(staging);
staging.exec(`CREATE TABLE IF NOT EXISTS outcomes(
  tmdb_id TEXT PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL,
  attempts INTEGER NOT NULL, file_id INTEGER, checked_at TEXT NOT NULL
)`);

const credentials = JSON.parse(await readFile(resolve(folder, '../opensubtitles.credentials.json'), 'utf8'));
let imdbQuery = 0;
const client = createOpenSubtitlesClient({...credentials, fetchImpl(input, options) {
  const url = new URL(input);
  if (imdbQuery && url.origin === 'https://api.opensubtitles.com' && url.pathname === '/api/v1/subtitles') {
    url.searchParams.delete('tmdb_id');
    url.searchParams.set('imdb_id', String(imdbQuery));
  }
  return fetch(url, options);
}});

const startedAt = new Date().toISOString();
let quota, stopRequested = false;
let state = 'starting';
let remaining = 0;
let pending = 0;
let lastPublished = 0;
let lastFilm;
let detail;
let recovery;
process.on('SIGINT', () => { stopRequested = true; });
process.on('SIGTERM', () => { stopRequested = true; });
process.on('message', message => { if(message?.type==='stop-import')stopRequested=true; });

async function writeStatus() {
  const totals = Object.fromEntries(staging.prepare('SELECT state, count(*) n FROM outcomes GROUP BY state').all().map(row => [row.state, row.n]));
  const status = {pid: process.pid, state, startedAt, updatedAt: new Date().toISOString(),
    remaining, pending, totals, lastPublished, lastFilm, quota, detail, recovery};
  await writeFile(statusPath + '.tmp', JSON.stringify(status, null, 2));
  await rename(statusPath + '.tmp', statusPath);
}

function filmQueue() {
  const indexedListings = new Set(index.prepare("SELECT DISTINCT movie_id FROM subtitle_documents WHERE language='en' AND quality='human'").all().map(row => row.movie_id));
  const stagedListings = new Set(staging.prepare('SELECT DISTINCT movie_id FROM subtitle_tracks').all().map(row => row.movie_id));
  const done = new Set(staging.prepare('SELECT tmdb_id FROM outcomes').all().map(row => row.tmdb_id));
  const covered = new Set();
  const films = new Map();
  const listings = catalogue.prepare(`SELECT m.id,m.title,m.year,m.director,m.director_scope,
    coalesce(nullif(m.duration_seconds,0), m.runtime_minutes*60) AS duration,
    x.external_id AS tmdbId
    FROM movies m JOIN movie_external_ids x ON x.movie_id=m.id AND x.source='tmdb'
    WHERE m.content_type='film' AND x.external_id LIKE 'movie:%'`);
  for (const film of listings.iterate()) {
    if (indexedListings.has(film.id) || stagedListings.has(film.id)) covered.add(film.tmdbId);
    if (done.has(film.tmdbId) || !film.year || !(film.duration > 0)) continue;
    if (!films.has(film.tmdbId)) films.set(film.tmdbId, []);
    films.get(film.tmdbId).push(film);
  }
  const priority = film => {
    if (film.director && directorNames(film.director).some(name => preferred.has(directorIdentity(name)))) return 0;
    return matchesStyles.some(match => match(film)) ? 1 : 2;
  };
  return [...films].filter(([id]) => !covered.has(id)).map(([, listings]) => {
    for (const film of listings) film.priority = priority(film);
    listings.sort((a, b) => a.priority - b.priority || a.id - b.id);
    return listings;
  }).sort(([a], [b]) => (requestedOrder.get(a.tmdbId) ?? Infinity) - (requestedOrder.get(b.tmdbId) ?? Infinity) || a.priority - b.priority ||
    Number(b.year >= 1930) - Number(a.year >= 1930) || a.id - b.id);
}

function timingFits(cues, duration) {
  const start = cues[0].startMs / 1000;
  const end = cues.at(-1).endMs / 1000;
  const words = cues.flatMap(cue => cue.text.toLowerCase().match(/\b[a-z]+\b/g) || []);
  return subtitleMeetsCoverage(cues, duration) && start <= Math.min(420, duration * 0.18) &&
    end >= duration * (duration < 2700 ? 0.78 : 0.84) && end <= duration + Math.max(105, duration * 0.04) &&
    words.filter(word => englishWords.has(word)).length >= words.length * 0.14;
}

async function readSubtitle(fileId) {
  const path = resolve(folder, fileId + '.srt');
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const downloaded = await client.download(fileId);
  quota = downloaded.quota;
  await writeFile(path + '.tmp', downloaded.text);
  await rename(path + '.tmp', path);
  return downloaded.text;
}

const getEvidence = catalogue.prepare("SELECT evidence_json FROM movie_external_ids WHERE movie_id=? AND source='tmdb'");
async function findTrack(film) {
  const evidence = JSON.parse(getEvidence.get(film.id)?.evidence_json || '{}');
  const imdbId = Number(evidence.imdbId?.slice(2));
  const tmdbId = Number(film.tmdbId.split(':')[1]);
  const years = new Set([film.year, film.year + 1]);
  if (evidence.catalogYear === film.year) {
    years.add(evidence.tmdbReleaseYear);
    years.add(evidence.corroboratedReleaseYear);
  }
  const attempted = new Set();
  for (const lookup of [0, ...(imdbId ? [imdbId] : [])]) {
    imdbQuery = lookup;
    const candidates = [];
    for (let page = 1; page <= 4; page++) {
      const result = await client.search(film, {page});
      for (const hit of result.data || []) {
        const attributes = hit.attributes;
        const feature = attributes?.feature_details;
        if (!feature || !years.has(Number(feature.year))) continue;
        if (Number(feature.tmdb_id) > 0 && Number(feature.tmdb_id) !== tmdbId) continue;
        if (lookup && Number(feature.imdb_id) !== lookup) continue;
        if (!lookup && Number(feature.tmdb_id) !== tmdbId) continue;
        if (imdbId && Number(feature.imdb_id) > 0 && Number(feature.imdb_id) !== imdbId) continue;
        const candidate = {...hit, attributes: {...attributes, feature_details: {...feature, tmdb_id: tmdbId}}};
        if (rankSubtitles([candidate], {...film, year: Number(feature.year)}).length &&
            !alternateEdition.test(attributes.release || '')) candidates.push(hit);
      }
      if (candidates.length >= 8 || page >= Number(result.total_pages || 1) || !result.data?.length) break;
    }
    candidates.sort((a, b) => Number(commonRelease.test(b.attributes.release || '')) - Number(commonRelease.test(a.attributes.release || '')) ||
      Number(b.attributes.from_trusted) - Number(a.attributes.from_trusted) ||
      b.attributes.download_count - a.attributes.download_count);
    for (const hit of candidates) {
      const fileId = hit.attributes.files[0].file_id;
      if (attempted.size >= 6) break;
      if (attempted.has(fileId)) continue;
      attempted.add(fileId);
      const raw=await readSubtitleCandidate(readSubtitle,fileId);
      if(raw===null)continue;
      let cues;
      try { cues = parseSubtitles(raw); } catch { continue; }
      if (timingFits(cues, film.duration)) {
        return {fileId, hit, cues, attempts: attempted.size};
      }
    }
    if (attempted.size >= 6) break;
  }
  return {attempts: attempted.size};
}

function publishTracks() {
  if (!staging.prepare('SELECT 1 FROM subtitle_tracks LIMIT 1').get()) return 0;
  const model = staging.prepare("SELECT value FROM metadata WHERE key='subtitleModel'").get()?.value;
  if (model !== MODEL_KEY) throw new Error('Staged tracks use a different search model.');
  index.prepare('ATTACH DATABASE ? AS staged').run(stagingPath);
  let published;
  try {
    index.exec('BEGIN IMMEDIATE');
    const filter = `NOT EXISTS (SELECT 1 FROM main.subtitle_tracks current
      WHERE current.movie_id=source.movie_id AND current.language='en' AND current.quality='human')`;
    index.exec(`INSERT INTO main.subtitle_documents SELECT source.* FROM staged.subtitle_documents source WHERE ${filter}`);
    published = index.prepare(`INSERT INTO main.subtitle_tracks SELECT source.* FROM staged.subtitle_tracks source WHERE ${filter}`).run().changes;
    if (published) {
      const put = index.prepare('INSERT OR REPLACE INTO metadata VALUES (?,?)');
      put.run('subtitleModel', MODEL_KEY);
      put.run('subtitlesBuiltAt', new Date().toISOString() + '-catalogue-' + process.pid);
    }
    index.exec('COMMIT');
  } catch (error) {
    index.exec('ROLLBACK');
    throw error;
  } finally {
    index.exec('DETACH DATABASE staged');
  }
  staging.exec(`BEGIN IMMEDIATE;
    UPDATE outcomes SET state='indexed' WHERE state='staged';
    DELETE FROM subtitle_documents;
    DELETE FROM subtitle_tracks;
    COMMIT`);
  return published;
}

async function publish() {
  state = 'publishing';
  await writeStatus();
  lastPublished = publishTracks();
  pending = 0;
  const source = new DatabaseSync(indexPath, {readOnly: true});
  const retrieval = createRetrieval(indexPath + '.candidates.sqlite');
  try {
    source.exec('BEGIN');
    const metadata = Object.fromEntries(source.prepare('SELECT * FROM metadata').all().map(row => [row.key, row.value]));
    retrieval.sync(source, metadata);
    source.exec('COMMIT');
    retrieval.warm();
  } finally {
    retrieval.close();
    source.close();
  }
  console.log(JSON.stringify({published: lastPublished, remaining}));
  state = 'running';
  await writeStatus();
}

try {
  const queue = filmQueue();
  remaining = queue.length;
  state = 'running';
  await writeStatus();
  console.log(JSON.stringify({state, remaining}));
  await publish();
  const record = staging.prepare('INSERT INTO outcomes VALUES (?,?,?,?,?,?)');
  let publishEvery = 8;
  for (const [film, ...otherListings] of queue) {
    if (stopRequested || client.remaining === 0) break;
    const result = await findTrack(film);
    let outcome = result.attempts ? 'needs-timing-review' : 'no-track-found';
    if (result.hit) {
      const targets = [film, ...otherListings.filter(row => row.year === film.year && Math.abs(row.duration - film.duration) <= 75)];
      const track = {key: 'opensubtitles:' + result.hit.id + ':' + result.fileId, language: 'en',
        quality: 'human', sourceUrl: result.hit.attributes.url, termsUrl};
      await saveSubtitleTrack(staging, targets, track, result.cues, embed);
      pending++;
      outcome = 'staged';
    }
    record.run(film.tmdbId, film.title, outcome, result.attempts, result.fileId ?? null, new Date().toISOString());
    lastFilm = {title: film.title, id: film.id, outcome};
    remaining--;
    await writeStatus();
    console.log(JSON.stringify(lastFilm));
    if (pending >= publishEvery || (pending && requestedOrder.has(film.tmdbId))) {
      await publish();
      publishEvery = 100;
    }
    await delay(150);
  }
  if (pending) await publish();
  state = stopRequested ? 'paused' : remaining ? 'quota-reached' : 'queue-complete';
} catch (error) {
  recovery = importFailure(error);
  state = [406, 429].includes(error.status) ? 'provider-limit' : 'paused-on-error';
  detail = error.message;
  if (pending) {
    try { await publish(); } catch (publishError) {
      detail += '. Publishing: ' + publishError.message;
      if(!importFailure(publishError).retryable)recovery=importFailure(publishError);
    }
    state = [406, 429].includes(error.status) ? 'provider-limit' : 'paused-on-error';
  }
  process.exitCode = recovery.exitCode;
} finally {
  await writeStatus();
  console.log(JSON.stringify({state, detail, pending, remaining, quota}));
  index.close();
  staging.close();
  catalogue.close();
  lock.close();
  if(process.connected)process.disconnect();
}
