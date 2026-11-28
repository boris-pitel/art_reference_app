import {ensureCreditScope} from './credit-scope.js';
import { DatabaseSync } from 'node:sqlite';
import { validate } from './validate.js';
import {ensureAccessSchema} from './access.js';
import {ensureDirectors,syncDirectors} from './directors.js';

export function openDatabase(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > 3) { db.close(); throw new Error('Database schema is newer than this application'); }
  if (version === 0) db.exec(`
    BEGIN;
    CREATE TABLE providers (id TEXT PRIMARY KEY, name TEXT NOT NULL, website TEXT NOT NULL);
    CREATE TABLE movies (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, year INTEGER, director TEXT,
      country TEXT, cast_text TEXT, language_subtitles TEXT, runtime_minutes INTEGER,
      poster_url TEXT, description TEXT
    );
    CREATE TABLE provider_movies (
      id INTEGER PRIMARY KEY, provider_id TEXT NOT NULL REFERENCES providers(id),
      provider_movie_id TEXT NOT NULL, movie_id INTEGER NOT NULL REFERENCES movies(id),
      watch_url TEXT NOT NULL, source_url TEXT NOT NULL, checked_at TEXT NOT NULL,
      details_status TEXT, UNIQUE(provider_id, provider_movie_id)
    );
    CREATE TABLE availability (
      provider_movie_id INTEGER NOT NULL REFERENCES provider_movies(id),
      country_code TEXT NOT NULL, access_type TEXT NOT NULL, url TEXT NOT NULL,
      checked_at TEXT NOT NULL, PRIMARY KEY(provider_movie_id, country_code, access_type)
    );
    CREATE INDEX provider_movies_movie ON provider_movies(movie_id);
    PRAGMA user_version=1;
    COMMIT;
  `);
  if (version < 2) db.exec(`
    BEGIN;
    ALTER TABLE movies ADD COLUMN duration_seconds INTEGER;
    ALTER TABLE movies ADD COLUMN genres_json TEXT;
    ALTER TABLE movies ADD COLUMN spoken_languages_json TEXT;
    ALTER TABLE movies ADD COLUMN subtitles TEXT;
    PRAGMA user_version=2;
    COMMIT;
  `);
  if (version < 3) db.exec(`
    BEGIN;
    ALTER TABLE movies ADD COLUMN content_type TEXT NOT NULL DEFAULT 'film' CHECK(content_type IN ('film','series'));
    ALTER TABLE movies ADD COLUMN season_count INTEGER;
    PRAGMA user_version=3;
    COMMIT;
  `);
  ensureCreditScope(db);
  ensureAccessSchema(db);
  db.exec('CREATE INDEX IF NOT EXISTS movies_director_search ON movies(director)');
  ensureDirectors(db);
  syncDirectors(db);
  return db;
}

export function importMovies(db, provider, input, { filterRows, resolveMovieId, preserveMovieMetadata = false } = {}) {
  const rows = validate(input, provider); // Validate the whole batch before mutations.
  let inserted = 0, updated = 0, skipped = 0, linked = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    const pending = filterRows ? filterRows(rows) : rows;
    skipped = rows.length - pending.length;
    if (!pending.length && filterRows) {
      db.exec('COMMIT');
      return { inserted, updated, skipped, total: rows.length };
    }
    db.prepare(`INSERT INTO providers VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,website=excluded.website`)
      .run(provider.id, provider.name, provider.website);
    for (const row of pending) {
      const existing = db.prepare('SELECT * FROM provider_movies WHERE provider_id=? AND provider_movie_id=?').get(provider.id, row.providerMovieId);
      if (existing && Date.parse(existing.checked_at) > Date.parse(row.checkedAt)) { skipped++; continue; }
      const values = [row.title, row.year, row.director, row.country, row.cast, row.languageSubtitles, row.runtimeMinutes, row.posterUrl, row.description];
      const matchedId = existing ? null : resolveMovieId?.(row);
      if (matchedId != null && !db.prepare('SELECT id FROM movies WHERE id=?').get(matchedId)) throw new Error('Matched movie does not exist');
      let movieId;
      if (existing) {
        movieId = existing.movie_id;
        if (!preserveMovieMetadata) db.prepare(`UPDATE movies SET title=?, year=COALESCE(?,year), director=COALESCE(?,director),
          country=COALESCE(?,country,'unknown'),cast_text=COALESCE(?,cast_text),language_subtitles=COALESCE(?,language_subtitles),
          runtime_minutes=COALESCE(?,runtime_minutes),poster_url=COALESCE(?,poster_url),description=COALESCE(?,description) WHERE id=?`).run(...values, movieId);
        updated++;
      } else if (matchedId != null) {
        movieId = matchedId;
        linked++;
      } else {
        movieId = db.prepare('INSERT INTO movies (title,year,director,country,cast_text,language_subtitles,runtime_minutes,poster_url,description) VALUES (?,?,?,?,?,?,?,?,?)').run(...values.map((value,index)=>index===3?(value??'unknown'):value)).lastInsertRowid;
        inserted++;
      }
      if (!preserveMovieMetadata || (!existing && matchedId == null)) {
        db.prepare(`UPDATE movies SET duration_seconds=COALESCE(?,duration_seconds), genres_json=COALESCE(?,genres_json),
          spoken_languages_json=COALESCE(?,spoken_languages_json), subtitles=COALESCE(?,subtitles) WHERE id=?`)
          .run(row.durationSeconds, row.genres == null ? null : JSON.stringify(row.genres),
            row.spokenLanguages == null ? null : JSON.stringify(row.spokenLanguages), row.subtitles, movieId);
        if(row.directorScope)db.prepare('UPDATE movies SET director_scope=? WHERE id=?').run(row.directorScope,movieId);
        db.prepare('UPDATE movies SET content_type=COALESCE(?,content_type),season_count=COALESCE(?,season_count) WHERE id=?')
          .run(row.contentType ?? null, row.seasonCount ?? null, movieId);
      }
      db.prepare(`INSERT INTO provider_movies(provider_id,provider_movie_id,movie_id,watch_url,source_url,checked_at,details_status)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT(provider_id,provider_movie_id) DO UPDATE SET
        watch_url=excluded.watch_url,source_url=excluded.source_url,checked_at=excluded.checked_at,details_status=excluded.details_status`)
        .run(provider.id,row.providerMovieId,movieId,row.watchUrl,row.sourceUrl,row.checkedAt,row.detailsStatus);
      const listingId = existing?.id ?? db.prepare('SELECT id FROM provider_movies WHERE provider_id=? AND provider_movie_id=?').get(provider.id,row.providerMovieId).id;
      // Offers represent this listing's current verified country observations.
      db.prepare('DELETE FROM availability WHERE provider_movie_id=?').run(listingId);
      for (const offer of row.offers) db.prepare('INSERT INTO availability VALUES (?,?,?,?,?)').run(listingId,offer.countryCode,offer.accessType,offer.url,row.checkedAt);
      db.prepare('DELETE FROM provider_access_options WHERE listing_id=?').run(listingId);
      for(const option of row.accessOptions||[])db.prepare('INSERT INTO provider_access_options VALUES (?,?,?,?,?,?,?)').run(listingId,option.countryCode,option.accessType,option.externalProviderId,option.providerName,option.url,row.checkedAt);
    }
    syncDirectors(db,{transaction:false});
    db.exec('COMMIT');
    return { inserted, updated, skipped, ...(resolveMovieId ? {linked} : {}), total: rows.length };
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
