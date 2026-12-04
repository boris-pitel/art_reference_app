import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { backup } from 'node:sqlite';
import { openDatabase, importMovies } from '../../core/database.js';
import { createTmdb } from '../../enrichment/tmdb.js';
import { directorKey } from '../../public/catalogue.js';
import { discoverAll } from '../prime_video/discover.js';
import { parsePrime } from '../prime_video/parse.js';
import { indexNetflixPlots } from './index-plots.js';

const provider = { id: 'netflix', name: 'Netflix US', website: 'https://www.netflix.com/' };
const titleKey = title => directorKey(title || '');

export function libraryMatches(db) {
  const titles = new Map();
  function rememberTitle(title, year) {
    const key = titleKey(title);
    if (!titles.has(key)) titles.set(key, new Set());
    titles.get(key).add(year);
  }
  for (const row of db.prepare("SELECT title,year FROM movies WHERE content_type='film'").all()) {
    rememberTitle(row.title, row.year);
  }
  const tmdb = new Set();
  const imdb = new Set();
  for (const row of db.prepare(`SELECT pm.source_url, pm.provider_movie_id, pm.provider_id
    FROM provider_movies pm JOIN movies m ON m.id=pm.movie_id WHERE m.content_type='film'`).all()) {
    const id = /^https:\/\/www\.themoviedb\.org\/movie\/(\d+)\/?$/.exec(row.source_url)?.[1];
    if (id) tmdb.add('movie:' + id);
    if (row.provider_id === 'netflix') tmdb.add(row.provider_movie_id);
  }
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='movie_external_ids'").get()) {
    for (const row of db.prepare(`SELECT source,external_id FROM movie_external_ids e
      JOIN movies m ON m.id=e.movie_id WHERE m.content_type='film'`).all()) {
      if (row.source === 'tmdb') tmdb.add(row.external_id);
      if (row.source === 'imdb') imdb.add(row.external_id);
    }
  }
  return {
    tmdb,
    remember(row) {
      tmdb.add(row.providerMovieId);
      if (row.rawSource?.imdbId) imdb.add(row.rawSource.imdbId);
      rememberTitle(row.title, row.year);
      if (row.rawSource?.originalTitle) rememberTitle(row.rawSource.originalTitle, row.year);
    },
    has(row) {
      if (tmdb.has(row.providerMovieId) || imdb.has(row.rawSource?.imdbId)) return true;
      return [row.title, row.rawSource?.originalTitle, ...(row.rawSource?.alternateTitles || [])]
        .filter(Boolean).some(title => [...(titles.get(titleKey(title)) || [])]
          .some(year => !year || !row.year || Math.abs(year - row.year) <= 1));
    },
  };
}

export async function collect(options = []) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const data = resolve(root, 'data');
  let database = resolve(data, 'movies.sqlite');
  let apply = false;
  for (let i = 0; i < options.length; i++) {
    if (options[i] === '--apply') apply = true;
    else if (options[i] === '--db' && options[i+1] && !options[i+1].startsWith('--')) database = resolve(options[++i]);
    else throw new Error('Unknown or incomplete Netflix option: ' + options[i]);
  }
  loadEnvFile(resolve(root, '.env'));
  let nextRequest = 0;
  const client = createTmdb(resolve(data, 'netflix-cache'), {
    token: process.env.TMDB_READ_ACCESS_TOKEN, apiKey: process.env.TMDB_API_KEY,
    maxRequests: 20000, intervalMs: 0, cacheTtlMs: 86400000,
    async fetcher(url, options) {
      const now = Date.now();
      const scheduled = Math.max(now, nextRequest);
      nextRequest = scheduled + 85;
      if (scheduled > now) await delay(scheduled - now);
      return fetch(url, options);
    },
  });
  const db = openDatabase(database);
  try {
    const { data: catalogue } = await client.request('/watch/providers/movie', { watch_region: 'US' });
    const services = catalogue.results.filter(service => service.provider_id === 8 || service.provider_id === 1796)
      .map(service => ({ id: service.provider_id, name: service.provider_name }));
    if (!services.some(service => service.id === 8 && service.name === 'Netflix')) throw new Error('Netflix US provider missing from TMDb');
    const subscriptions = new Set(services.map(service => service.id));
    const { items } = await discoverAll(client, 'movie', services, ({ page, pages }) => {
      if (page === 1 || page % 50 === 0) console.log(`Netflix discovery page ${page}/${pages}`);
    }, { monetization: 'flatrate' });
    const existing = libraryMatches(db);
    const rows = [];
    let known = 0, similar = 0, unavailable = 0, done = 0;
    let backupPath;
    const totals = { inserted: 0, skippedDuringImport: 0 };
    async function flush() {
      if (!apply || !rows.length) return;
      if (!backupPath) {
        await mkdir(resolve(data, 'backups'), { recursive: true });
        backupPath = resolve(data, `backups/before-netflix-${Date.now()}.sqlite`);
        await backup(db, backupPath);
      }
      const result = importMovies(db, provider, rows, { filterRows(batch) {
        const latest = libraryMatches(db);
        return batch.filter(row => {
          if (latest.has(row)) return false;
          latest.remember(row);
          return true;
        });
      } });
      totals.inserted += result.inserted;
      totals.skippedDuringImport += result.skipped;
      rows.length = 0;
    }
    console.log(`Netflix US discovery found ${items.length} films.`);
    for (let offset = 0; offset < items.length; offset += 8) {
      const batch = items.slice(offset, offset + 8);
      const checked = await Promise.all(batch.map(async ({ id }) => {
        if (existing.tmdb.has('movie:' + id)) return { known: true };
        const { data: item, checkedAt } = await client.request('/movie/' + id, {
          append_to_response: 'credits,keywords,external_ids,watch/providers,alternative_titles',
        });
        if (item.id !== id) throw new Error('TMDb detail identity differs from discovery');
        const row = parsePrime(item, 'movie', services, checkedAt, { target: provider, subscriptions });
        if (!row.excluded) {
          row.rawSource.originalTitle = item.original_title;
          row.rawSource.alternateTitles = (item.alternative_titles?.titles || []).map(entry => entry.title);
        }
        return row;
      }));
      for (const row of checked) {
        if (row.known) known++;
        else if (row.excluded) unavailable++;
        else if (existing.has(row)) similar++;
        else {
          rows.push(row);
          existing.remember(row);
        }
      }
      done += batch.length;
      if (done % 200 === 0) {
        await flush();
        console.log(`Netflix checked ${done}/${items.length}. Added ${totals.inserted}, existing or possible matches ${known + similar}.`);
      }
    }
    await flush();
    if (apply && database === resolve(data, 'movies.sqlite')) await indexNetflixPlots();
    console.log(JSON.stringify({ discovered: items.length, known, similar, unavailable,
      ...totals, previewOnly: !apply, candidates: rows.length, backupPath }, null, 2));
  } finally {
    db.close();
  }
}
