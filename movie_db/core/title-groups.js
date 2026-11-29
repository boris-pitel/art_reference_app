import {directorKey, directorNames, searchText} from '../public/catalogue.js';

export function titleGroups(db, movies, externalIds) {
  const identities = new Map();
  const tmdbByImdb = new Map();
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='movie_external_ids'").get()) {
    for (const {movie_id, source, external_id} of externalIds ?? db.prepare("SELECT movie_id,source,external_id FROM movie_external_ids WHERE source IN ('tmdb','imdb')").iterate()) {
      if (source === 'tmdb' ? !/^(movie|tv):[1-9]\d*$/.test(external_id) : !/^tt\d+$/.test(external_id)) continue;
      if (!identities.has(movie_id)) identities.set(movie_id, {});
      identities.get(movie_id)[source] = external_id;
    }
  }
  for (const movie of movies) {
    const {tmdb, imdb} = identities.get(movie.id) ?? {};
    if (!tmdb || !imdb) continue;
    const key = (movie.content_type ?? 'film') + ':' + imdb;
    if (!tmdbByImdb.has(key)) tmdbByImdb.set(key, new Set());
    tmdbByImdb.get(key).add(tmdb);
  }
  const keys = new Map(), fingerprints = new Map();
  for (const movie of movies) {
    const type = movie.content_type ?? 'film';
    const {tmdb, imdb} = identities.get(movie.id) ?? {};
    if (tmdb) keys.set(movie.id, type + ':' + tmdb);
    else if (imdb) {
      const matches = tmdbByImdb.get(type + ':' + imdb);
      keys.set(movie.id, type + ':' + (matches?.size === 1 ? [...matches][0] : imdb));
    }

    const directors = [...new Set(directorNames(movie.director).map(directorKey))].sort();
    const title = searchText(movie.title).trim().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ');
    if (!movie.year || !directors.length || !title) continue;
    const fingerprint = JSON.stringify([type, title, movie.year, directors]);
    if (!fingerprints.has(fingerprint)) fingerprints.set(fingerprint, []);
    fingerprints.get(fingerprint).push(movie.id);
  }
  for (const [fingerprint, ids] of fingerprints) {
    if (ids.length < 2) continue;
    const verified = new Set(ids.map(id => keys.get(id)).filter(Boolean));
    if (verified.size > 1) continue;
    const key = verified.values().next().value ?? fingerprint;
    for (const id of ids) keys.set(id, key);
  }
  const groups = new Map(), aliases = new Map();
  for (const [id, key] of keys) {
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(id);
  }
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    ids.sort((a, b) => a - b);
    for (const id of ids) aliases.set(id, ids);
  }
  const workId = id => aliases.get(id)?.[0] ?? id;
  return {workId, members: id => aliases.get(id) ?? [id], total: movies.length - aliases.size + new Set(aliases.values()).size};
}

// Details need work identities, not the full catalogue, actor index or offers.
// Subtitle/offer updates change data_version too; retain grouping when its
// actual inputs have not changed. total_changes also catches same-connection writes.
export function createTitleGroupCache(db) {
  let revision, signature, cached;
  return () => {
    const current = JSON.stringify([db.prepare('PRAGMA data_version').get().data_version,
      db.prepare('SELECT total_changes() AS changes').get().changes]);
    if (cached && current === revision) return cached;
    const movies = db.prepare('SELECT id,title,year,director,content_type FROM movies ORDER BY id').all();
    const externalIds = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='movie_external_ids'").get()
      ? db.prepare("SELECT movie_id,source,external_id FROM movie_external_ids WHERE source IN ('tmdb','imdb') ORDER BY movie_id,source").all() : [];
    const next = JSON.stringify([movies, externalIds]);
    if (!cached || next !== signature) cached = titleGroups(db, movies, externalIds);
    signature = next;
    revision = current;
    return cached;
  };
}

export function uniqueWorks(items, workId, idOf = item => item.id) {
  const seen = new Set();
  return items.filter(item => {
    const key = workId(idOf(item));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Keep the matching listing ID and evidence, while presenting one stable title
// for the verified work across providers (including translated titles and years).
export function canonicalPresentation(movie, canonical) {
  if (!canonical || movie.id === canonical.id) return movie;
  return {...movie, title:canonical.title, year:canonical.year??movie.year,
    poster_url:canonical.poster_url||movie.poster_url, workId:canonical.id};
}
