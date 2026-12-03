import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { savePlots } from '../enrichment/omdb.js';
import { indexMovies } from '../isearch/update-movies.js';

const databasePath = fileURLToPath(new URL('../data/movies.sqlite', import.meta.url));
const indexPath = fileURLToPath(new URL('../data/isearch.sqlite', import.meta.url));
const sourceUrl = 'https://mosfilm.ru/cinema/films/ko-mne-mukhtar/';
const synopses = {
  en: 'A police dog named Mukhtar is trained by Soviet police lieutenant Glazychev. The shepherd and the police officer work together on dangerous cases.',
  ru: 'Советская драма про милицейскую собаку по кличке Мухтар. Лейтенант милиции Глазычев воспитывает овчарку, которая становится служебной собакой и помогает ему в опасных ситуациях.',
};

const db = new DatabaseSync(databasePath);
let movie;
try {
  db.exec('PRAGMA busy_timeout=10000; PRAGMA foreign_keys=ON');
  const rows = db.prepare(`SELECT m.id, m.title, m.year FROM movies m
    JOIN provider_movies p ON p.movie_id=m.id
    WHERE p.provider_id='mosfilm' AND p.provider_movie_id='ko-mne-mukhtar'`).all();
  assert.equal(rows.length, 1);
  [movie] = rows;
  assert.equal(movie.title, 'Ко мне, Мухтар!');
  assert.equal(movie.year, 1964);
  const checkedAt = new Date().toISOString();
  savePlots(db, Object.entries(synopses).map(([language, plot]) => ({
    row: movie, status: 'matched', source: 'reviewed-synopsis:' + language,
    plot, sourceUrl, checkedAt,
    evidence: { officialSourceVerified: true, method: 'Summary of the official Mosfilm synopsis', language },
  })));
} finally {
  db.close();
}

console.log(JSON.stringify(await indexMovies({ databasePath, indexPath, movieIds: [movie.id] })));
