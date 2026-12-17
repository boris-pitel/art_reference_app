import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {ensureDirectors,syncDirectors,directorSuggestions,correctedDirectorMovieIds} from '../core/directors.js';

test('director migration preserves credits, normalizes variants, handles joint credits and is repeatable',()=>{
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON;CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT,director TEXT)');
 const credits=['Andrzej Wajda','Agnès Varda','Agnes Varda','Joel & Ethan Coen','Smith, Jr.; Other Director',null,'Unknown'];const add=db.prepare('INSERT INTO movies VALUES(?,?,?)');credits.forEach((credit,i)=>add.run(i+1,'Film '+i,credit));
 try{ensureDirectors(db);assert.equal(syncDirectors(db),7);assert.deepEqual(db.prepare('SELECT director FROM movies ORDER BY id').all().map(r=>r.director),credits);
 assert.deepEqual(directorSuggestions(db,'wajda'),['Andrzej Wajda']);assert.deepEqual(directorSuggestions(db,'AGNES'),['Agnès Varda']);assert.deepEqual(directorSuggestions(db,'agnès v'),['Agnès Varda']);
 assert.deepEqual(directorSuggestions(db,'coen').sort(),['Ethan Coen','Joel Coen']);assert.equal(db.prepare('SELECT movie_count FROM directors WHERE name_key=?').get('agnesvarda').movie_count,2);
 assert.equal(db.prepare('SELECT count(*) AS n FROM movie_directors WHERE movie_id=4').get().n,2);assert.equal(db.prepare('SELECT count(*) AS n FROM movie_directors WHERE movie_id IN (6,7)').get().n,0);
 const before=db.prepare('SELECT * FROM movie_directors ORDER BY movie_id,director_id').all();ensureDirectors(db);assert.equal(syncDirectors(db),0);assert.deepEqual(db.prepare('SELECT * FROM movie_directors ORDER BY movie_id,director_id').all(),before);
 const plan=db.prepare('EXPLAIN QUERY PLAN SELECT director_id FROM director_search_terms WHERE term>=? AND term<?').all('waj','wak').map(r=>r.detail).join(' ');assert.match(plan,/SEARCH.*INDEX/);
 }finally{db.close();}
});

test('external edits, rollback and deletion keep director links and counts correct',()=>{
 const folder=mkdtempSync(join(tmpdir(),'frame-directors-')),path=join(folder,'catalogue.sqlite');const db=new DatabaseSync(path);db.exec('PRAGMA foreign_keys=ON;CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT,director TEXT)');ensureDirectors(db);const external=new DatabaseSync(path);
 try{
 external.exec("INSERT INTO movies VALUES(1,'First','Andrzej Wajda')");assert.deepEqual(directorSuggestions(db,'wajda'),['Andrzej Wajda']);
 external.exec("BEGIN;UPDATE movies SET director='Ingmar Bergman' WHERE id=1;ROLLBACK");assert.deepEqual(directorSuggestions(db,'wajda'),['Andrzej Wajda']);
 external.exec("UPDATE movies SET director='Ingmar Bergman; Agnès Varda' WHERE id=1");assert.deepEqual(directorSuggestions(db,'wajda'),[]);assert.deepEqual(directorSuggestions(db,'berg'),['Ingmar Bergman']);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM movie_directors').get().n,2);
 external.exec('DELETE FROM movies WHERE id=1');assert.equal(db.prepare('SELECT COUNT(*) AS n FROM movie_directors').get().n,0);assert.deepEqual(directorSuggestions(db,'berg'),[]);assert.ok(db.prepare('SELECT movie_count FROM directors').all().every(r=>r.movie_count===0));
 }finally{external.close();db.close();rmSync(folder,{recursive:true,force:true});}
});

test('a misspelled director name finds the closest director, but short and unrelated names do not',()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE movies(id INTEGER PRIMARY KEY,title TEXT,director TEXT)');
 const add=db.prepare('INSERT INTO movies VALUES(?,?,?)');['Rezo Chkheidze','Tengiz Abuladze; Rezo Chkheidze','Nana Chkheidze','Ang Lee','Martin Scorsese'].forEach((credit,i)=>add.run(i+1,'Film '+i,credit));
 try{ensureDirectors(db);
  assert.deepEqual(directorSuggestions(db,'Rezo Chkeidze'),['Rezo Chkheidze']);assert.deepEqual(directorSuggestions(db,'Scorcese'),['Martin Scorsese']);
  assert.deepEqual(directorSuggestions(db,'Chkeidze'),['Rezo Chkheidze','Nana Chkheidze']);
  assert.deepEqual([...correctedDirectorMovieIds(db,'Rezo Chkeidze')].sort(),[1,2]);
  assert.equal(correctedDirectorMovieIds(db,'Rezo Chkheidze'),null);assert.equal(correctedDirectorMovieIds(db,'Chkh'),null);
  assert.deepEqual(directorSuggestions(db,'Leo'),[]);assert.deepEqual(directorSuggestions(db,'Completely Different'),[]);
 }finally{db.close();}
});
