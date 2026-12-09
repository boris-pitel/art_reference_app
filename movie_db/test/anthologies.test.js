import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {anthologyReasons,directorCount,tagAnthologies,readAnthologies,withAnthologyGenre,imdbIdsByMovie} from '../core/anthologies.js';
import {matchesLength} from '../public/catalogue.js';

test('counts directors across separators',()=>{
 assert.equal(directorCount('Luchino Visconti, Mario Monicelli, Federico Fellini, Vittorio De Sica'),4);
 assert.equal(directorCount('Lem Collins; Marcus E. Munroe'),2);
 assert.equal(directorCount(null),0);
});

test('TMDB anthology keywords tag features but not single short segments',()=>{
 assert.deepEqual(anthologyReasons({title:'Dead of Night',runtime_minutes:103},{keywordIds:[9706]}),['TMDB: anthology']);
 assert.deepEqual(anthologyReasons({title:'La luxure',runtime_minutes:15},{keywordIds:[9706]}),[]);
 assert.deepEqual(anthologyReasons({title:'Shorts reel',runtime_minutes:30},{keywordIds:[190200]}),['TMDB: short compilation']);
 assert.deepEqual(anthologyReasons({title:'A Series',content_type:'series',runtime_minutes:50},{keywordIds:[9706]}),[]);
});

test('descriptions must describe a film made of parts, not just use the word anthology',()=>{
 const film=description=>anthologyReasons({title:'X',runtime_minutes:95,description});
 assert.equal(film('An anthology film made up of 15 stories about love.').length,1);
 assert.equal(film('A quintet of cabbies in five cities.').length,0);
 assert.equal(film('Featuring an international cast, this quintet of transitory tales stages encounters.').length,1);
 assert.equal(film('Engineer Paul Hicks, whose credits include The Beatles Anthology.').length,0);
 assert.equal(film('The film was to be a medium-length anthology of freedom songs.').length,0);
 assert.equal(film('Four segments directed by Fellini, Malle and Vadim.').length,1);
});

test('title clues need several directors or a shorts genre',()=>{
 assert.equal(anthologyReasons({title:'Shorts',runtime_minutes:89,director:'Robert Rodriguez'}).length,0);
 assert.equal(anthologyReasons({title:'London Calling: Brit Shorts',runtime_minutes:66,director:'A; B; C; D'}).length,1);
});

test('stores tags, adds the Anthology genre and keeps anthologies out of Shorts',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT,director TEXT,description TEXT,genres_json TEXT,runtime_minutes INTEGER,duration_seconds INTEGER,content_type TEXT);
  CREATE TABLE movie_subjects(movie_id INTEGER,source TEXT,source_id TEXT,keywords_json TEXT,source_url TEXT,evidence_json TEXT,checked_at TEXT);`);
 db.prepare('INSERT INTO movies VALUES(?,?,?,?,?,?,?,?)').run(1,'Dead of Night','A, B, C, D','','["Horror"]',103,null,'film');
 db.prepare('INSERT INTO movies VALUES(?,?,?,?,?,?,?,?)').run(2,'Kwaidan','Masaki Kobayashi','','["Shorts"]',null,null,'film');
 db.prepare('INSERT INTO movies VALUES(?,?,?,?,?,?,?,?)').run(3,'Plain film','Someone','A drama.','["Drama"]',90,null,'film');
 db.prepare("INSERT INTO movie_subjects VALUES(1,'tmdb','1',?,'u','{}','t')").run(JSON.stringify([{id:9706,name:'anthology'}]));
 db.prepare("INSERT INTO movie_subjects VALUES(2,'tmdb','2','[]','u',?,'t')").run(JSON.stringify({imdbId:'tt0058279'}));
 assert.equal(imdbIdsByMovie(db).get('tt0058279').has(2),true);
 const result=tagAnthologies(db,{wikidataImdb:new Set(['tt0058279']),now:()=>'2026-12-09'});
 assert.equal(result.total,2);
 const tags=readAnthologies(db);
 assert.deepEqual(tags.get(1),['TMDB: anthology']);
 assert.deepEqual(tags.get(2),['Wikidata: anthology film']);
 assert.equal(tags.has(3),false);
 const kwaidan=withAnthologyGenre({genres_json:'["Shorts"]'});
 assert.equal(kwaidan.genres_json,'["Shorts","Anthology"]');
 assert.equal(matchesLength(kwaidan,'short'),false);
 assert.equal(withAnthologyGenre({genres_json:'["Anthology"]'}).genres_json,'["Anthology"]');
});
