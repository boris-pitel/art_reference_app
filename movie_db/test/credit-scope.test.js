import test from 'node:test';
import assert from 'node:assert/strict';
import {matchesStyle} from '../public/styles.js';
import {filterMovies} from '../isearch/core.js';
import {openDatabase,importMovies} from '../core/database.js';
test('styles exclude aggregate episode credits and respect the New German Cinema period',()=>{
 const tatort={id:1,title:'Tatort',year:1970,content_type:'series',director:'Margarethe von Trotta',director_scope:'series_episodes'};
 assert.equal(matchesStyle(tatort,'new-german-cinema',''),false);assert.equal(matchesStyle({...tatort,director:'Jean-Luc Godard'},'french-new-wave',''),false);assert.equal(matchesStyle({year:2012,director:'Werner Herzog'},'new-german-cinema',''),false);assert.equal(matchesStyle({year:1972,director:'Werner Herzog'},'new-german-cinema',''),true);assert.equal(matchesStyle({year:1980,content_type:'series',director:'Rainer Werner Fassbinder',director_scope:'work'},'new-german-cinema',''),true);assert.equal(filterMovies([tatort],{director:'Margarethe von Trotta'}).length,1);
});
test('imports retain and validate the scope of series episode credits',()=>{
 const db=openDatabase(':memory:');try{const p={id:'test',name:'Test',website:'https://example.com'},row={providerId:'test',providerMovieId:'tv:1',title:'Test series',contentType:'series',director:'A Director',directorScope:'series_episodes',watchUrl:'https://example.com',sourceUrl:'https://example.com',checkedAt:'2026-11-01T00:00:00Z',offers:[]};importMovies(db,p,[row]);assert.equal(db.prepare('SELECT director_scope FROM movies').get().director_scope,'series_episodes');importMovies(db,p,[row]);assert.equal(db.prepare('SELECT count(*) n FROM movies').get().n,1);assert.throws(()=>importMovies(db,p,[{...row,directorScope:'creator'}]),/scope/);}finally{db.close();}
});
