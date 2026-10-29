import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { openDatabase, importMovies } from '../core/database.js';
import { createApp } from '../server.js';
import {savePlots} from '../enrichment/omdb.js';

test('read-only HTTP catalogue, details, missing IDs and route boundaries', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'movie-app-'));
  const path = join(folder, 'test.sqlite');
  const db = openDatabase(path);
  importMovies(db,{id:'test',name:'Test provider',website:'https://example.com'},[{
    providerId:'test',providerMovieId:'1',title:'Fixture film',year:2024,director:'Director',
    description:'Film description',durationSeconds:65,genres:['Drama'],spokenLanguages:['French'],watchUrl:'https://example.com/watch',sourceUrl:'https://example.com',
    checkedAt:'2026-10-27T00:00:00Z',offers:[]
  }]);
  const movieId=db.prepare('SELECT id FROM movies').get().id;
  savePlots(db,[{row:{id:movieId},status:'matched',imdbId:'tt1234567',plot:'Extended synopsis with a lighthouse.',checkedAt:'2026-10-28T00:00:00Z',evidence:{method:'fixture'}}]);
  db.close();
  const app = createApp(path);
  try {
    app.listen(0,'127.0.0.1'); await once(app,'listening');
    const base = `http://127.0.0.1:${app.address().port}`;
    const catalogue = await (await fetch(base+'/api/catalogue')).json();
    assert.equal(catalogue.movies.length,1);
    assert.equal(catalogue.movies[0].providers[0].name,'Test provider');
    for (const word of ['description','drama','french','test provider']) assert.ok(catalogue.movies[0].search_text.includes(word));
    assert.equal(catalogue.movies[0].checked_at,'2026-10-27T00:00:00Z');
    const details = await (await fetch(base+'/api/movies/'+catalogue.movies[0].id)).json();
    assert.equal(details.description,'Film description');
    assert.equal(details.extendedPlots[0].plot,'Extended synopsis with a lighthouse.');
    assert.ok(catalogue.movies[0].search_text.includes('lighthouse'));
    assert.equal(details.duration_seconds,65);
    assert.deepEqual(JSON.parse(details.genres_json),['Drama']);
    assert.deepEqual(JSON.parse(details.spoken_languages_json),['French']);
    assert.equal(details.listings[0].offers.length,0);
    assert.equal((await fetch(base+'/api/movies/999')).status,404);
    assert.equal((await fetch(base+'/data/movies.sqlite')).status,404);
    assert.equal((await fetch(base+'/api/catalogue',{method:'POST'})).status,405);
    const home = await fetch(base+'/');
    assert.equal(home.status,200); assert.match(await home.text(),/Your movie library/);
  } finally {
    if (app.listening) await new Promise(resolve => app.close(resolve));
    rmSync(folder,{recursive:true,force:true});
  }
});
