import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFilm, provider} from '../providers/azbyka/parse.js';
import {existingMovieResolver} from '../providers/azbyka/enrich.js';
import {openDatabase, importMovies} from '../core/database.js';

const checkedAt = '2026-11-06T00:00:00Z';
const page = (title, content) => `<h1>${title}</h1><meta property="og:image" content="https://example.com/poster.jpg">
<div class="article-single-content"><a class="video-playlist-link" data-id="first"></a>${content}</div>`;

test('Azbyka preserves line breaks and separates Russian metadata labels', () => {
  const row = parseFilm(page('Тест', '<p>A description.</p><p>Режиссёр: Имя Фамилия<br>Год выхода: 2012<br>Страна: Беларусь<br>В ролях: Первый Актёр, Второй Актёр</p><table><tr><td>Фильм [1:20:30]</td></tr></table>'),
    'https://azbyka.ru/video/test/', checkedAt);
  assert.equal(row.director, 'Имя Фамилия');
  assert.equal(row.year, 2012);
  assert.equal(row.country, 'Belarus');
  assert.equal(row.description, 'A description.');
  assert.equal(row.durationSeconds, 4830);
  assert.equal(row.cast, 'Первый Актёр, Второй Актёр');
});

test('Azbyka excludes lecture collections and entries without a movie player', () => {
  assert.ok(parseFilm(page('История', '<p>Цикл лекций о кино</p>'), 'https://azbyka.ru/video/review/', checkedAt).excluded);
  assert.ok(parseFilm('<h1>Фильм</h1><div class="article-single-content"><p>Описание</p></div>', 'https://azbyka.ru/video/test/', checkedAt).excluded);
});

test('verified cross-provider linking preserves movie metadata and stays idempotent', () => {
  const db = openDatabase(':memory:');
  const base = {providerId:'original',providerMovieId:'one',title:'Original title',year:2001,director:'Original Director',
    sourceUrl:'https://www.themoviedb.org/movie/42',watchUrl:'https://example.com/',checkedAt,offers:[]};
  try {
    importMovies(db, {id:'original',name:'Original',website:'https://example.com/'}, [base]);
    const row = {...base,providerId:provider.id,providerMovieId:'test',title:'Русское название',director:'Другой текст',
      description:'A source description',sourceUrl:'https://azbyka.ru/video/test/',rawSource:{tmdbId:'movie:42'}};
    const options = () => ({resolveMovieId:existingMovieResolver(db),preserveMovieMetadata:true});
    assert.equal(importMovies(db, provider, [row], options()).linked, 1);
    assert.equal(importMovies(db, provider, [row], options()).updated, 1);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM movies').get().n, 1);
    assert.equal(db.prepare('SELECT title FROM movies').get().title, 'Original title');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM provider_movies').get().n, 2);
    assert.throws(() => importMovies(db, provider, [{...row,providerMovieId:'bad'}], {resolveMovieId:() => 999}), /does not exist/);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM provider_movies').get().n, 2);
  } finally { db.close(); }
});
